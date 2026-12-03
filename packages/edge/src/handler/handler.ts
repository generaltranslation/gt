import { NoopCache } from '../caches/caches.js';
import {
  DEFAULT_CHUNK_PREFIX,
  DEFAULT_HEADERS_PREFIX,
  IMMUTABLE_CACHE_CONTROL,
  INTERNAL_FETCH_HEADER,
  NO_STORE_CACHE_CONTROL,
  PRIVATE_DOCUMENT_CACHE_CONTROL,
  STALE_REDIRECT_CACHE_CONTROL,
} from '../core/constants.js';
import {
  encodePathSegments,
  getLocaleHash,
  isPrivateHeadersPath,
  matchChunkRequest,
  matchSlotsRequest,
  validateRawPathTarget,
} from '../core/routing.js';
import {
  collapseSeparators,
  stripLeadingSlashes,
  stripSlashes,
  stripTrailingSlashes,
} from '../core/slashes.js';
import {
  GTSpliceError,
  normalizeHeaderReplacement,
  spliceChunkStream,
} from '../core/splice.js';
import type {
  AssetBody,
  AssetStore,
  CacheStore,
  GTEdgeAfterSpliceEvent,
  GTEdgeChunkEvent,
  GTEdgeHandleContext,
  GTEdgeHandler,
  GTEdgeHandlerOptions,
  GTEdgeHeadersEvent,
  GTEdgeMissingAssetEvent,
  GTEdgePlugin,
  GTEdgeRequestEvent,
  GTSpliceManifest,
  LocaleResolution,
  LocaleResolver,
  MatchChunkResult,
  MatchSlotsResult,
  SlotWrapperParts,
} from '../core/types.js';
import {
  createDefaultLocaleResolver,
  isI18nDisabled,
  normalizeLocaleResolution,
} from '../locale/resolveLocale.js';
import { manifestFromStore } from '../manifest/manifest.js';

const JS_CONTENT_TYPE = 'application/javascript; charset=utf-8';
const JSON_CONTENT_TYPE = 'application/json; charset=utf-8';
const HTML_CONTENT_TYPE = 'text/html; charset=utf-8';
const TEXT_CONTENT_TYPE = 'text/plain; charset=utf-8';
const DOCUMENT_CACHE_CONTROL = 'no-cache';
const ALLOWED_METHODS = 'GET, HEAD';
const NESTED_DOCUMENT_DESTINATIONS = new Set([
  'iframe',
  'frame',
  'fencedframe',
]);

type ObservationalHook =
  | 'onBeforeSplice'
  | 'onAfterSplice'
  | 'onCacheHit'
  | 'onCacheMiss';

type ObservationalEvent<K extends ObservationalHook> = Parameters<
  NonNullable<GTEdgePlugin[K]>
>[0];

type ChunkRoute = Extract<MatchChunkResult, { kind: 'chunk' }>;
type PassthroughRoute = Extract<MatchChunkResult, { kind: 'passthrough' }>;
type SlotRoute = Extract<MatchSlotsResult, { kind: 'slot' }>;
type BatchRoute = Extract<MatchSlotsResult, { kind: 'batch' }>;

type PluginRunner = {
  observe<K extends ObservationalHook>(
    hook: K,
    event: ObservationalEvent<K>,
    requestEvent: GTEdgeRequestEvent
  ): Promise<void>;
  onRequest(event: GTEdgeRequestEvent): Promise<Response | undefined>;
  onMissingAsset(event: GTEdgeMissingAssetEvent): Promise<Response | undefined>;
  rewriteHeaders(
    headers: Headers,
    event: GTEdgeHeadersEvent,
    requestEvent: GTEdgeRequestEvent
  ): void;
  reportError(error: unknown, event: GTEdgeRequestEvent | undefined): void;
};

function createPluginRunner(plugins: readonly GTEdgePlugin[]): PluginRunner {
  const reportError = (
    error: unknown,
    event: GTEdgeRequestEvent | undefined
  ): void => {
    for (const plugin of plugins) {
      if (!plugin.onError) continue;
      try {
        plugin.onError(error, event);
      } catch {
        // A throwing error reporter must never fail the request.
      }
    }
  };

  return {
    async observe(hook, event, requestEvent) {
      for (const plugin of plugins) {
        const fn = plugin[hook] as
          | ((event: ObservationalEvent<typeof hook>) => unknown)
          | undefined;
        if (!fn) continue;
        try {
          await fn.call(plugin, event);
        } catch (error) {
          reportError(error, requestEvent);
        }
      }
    },
    async onRequest(event) {
      for (const plugin of plugins) {
        if (!plugin.onRequest) continue;
        const result = await plugin.onRequest(event);
        if (result instanceof Response) return result;
      }
      return undefined;
    },
    async onMissingAsset(event) {
      for (const plugin of plugins) {
        if (!plugin.onMissingAsset) continue;
        try {
          const result = await plugin.onMissingAsset(event);
          if (result instanceof Response) return result;
        } catch (error) {
          reportError(error, event);
        }
      }
      return undefined;
    },
    rewriteHeaders(headers, event, requestEvent) {
      for (const plugin of plugins) {
        if (!plugin.rewriteHeaders) continue;
        try {
          plugin.rewriteHeaders(headers, event);
        } catch (error) {
          reportError(error, requestEvent);
        }
      }
    },
    reportError,
  };
}

/** Returns the path and query of an absolute URL exactly as spelled. */
function requestTargetFromUrl(requestUrl: string): string {
  const schemeEnd = requestUrl.indexOf('://');
  const authorityStart = schemeEnd === -1 ? 0 : schemeEnd + 3;
  const pathStart = requestUrl.indexOf('/', authorityStart);
  if (pathStart === -1) return '/';
  const hashStart = requestUrl.indexOf('#', pathStart);
  return hashStart === -1
    ? requestUrl.slice(pathStart)
    : requestUrl.slice(pathStart, hashStart);
}

function rawPathOf(rawTarget: string): string {
  const queryStart = rawTarget.indexOf('?');
  return queryStart === -1 ? rawTarget : rawTarget.slice(0, queryStart);
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function isUnderPrefix(pathname: string, prefix: string): boolean {
  const path = pathname.toLowerCase();
  const base = stripTrailingSlashes(prefix.toLowerCase());
  return path === base || path.startsWith(`${base}/`);
}

function targetsAnyPrefix(
  url: URL,
  rawTarget: string,
  prefixes: readonly string[]
): boolean {
  const rawPath = collapseSeparators(safeDecode(rawPathOf(rawTarget)));
  return prefixes.some(
    (prefix) =>
      isUnderPrefix(url.pathname, prefix) || isUnderPrefix(rawPath, prefix)
  );
}

function constantTimeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) {
    diff |= (a.charCodeAt(i) | 0) ^ (b.charCodeAt(i) | 0);
  }
  return diff === 0;
}

function plainResponse(
  status: number,
  body: string,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': TEXT_CONTENT_TYPE,
      'Cache-Control': NO_STORE_CACHE_CONTROL,
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function methodNotAllowed(): Response {
  return plainResponse(405, 'Method Not Allowed', { Allow: ALLOWED_METHODS });
}

function statusText(status: 400 | 404): string {
  return status === 400 ? 'Bad Request' : 'Not Found';
}

function isReadMethod(method: string): boolean {
  return method === 'GET' || method === 'HEAD';
}

function cancelBody(body: ReadableStream<Uint8Array> | null | undefined): void {
  if (body) body.cancel().catch(() => undefined);
}

function etagMatches(ifNoneMatch: string | null, etag: string): boolean {
  if (ifNoneMatch === null) return false;
  return ifNoneMatch.split(',').some((candidate) => {
    const value = candidate.trim();
    return (
      value === '*' ||
      (value.startsWith('W/') ? value.slice(2) : value) === etag
    );
  });
}

function slotsJson(
  header: string
): { ok: true; json: string } | { ok: false; error: GTSpliceError } {
  try {
    return { ok: true, json: normalizeHeaderReplacement(header) };
  } catch (error) {
    if (error instanceof GTSpliceError) return { ok: false, error };
    throw error;
  }
}

function looksLikeDocumentPath(pathname: string): boolean {
  if (pathname === '/') return true;
  const lastSegment = pathname.slice(pathname.lastIndexOf('/') + 1);
  if (lastSegment === '') return true;
  if (lastSegment.toLowerCase().endsWith('.html')) return true;
  return !lastSegment.includes('.');
}

function isDocumentRequest(request: Request, pathname: string): boolean {
  if (!looksLikeDocumentPath(pathname)) return false;
  const secFetchDest = request.headers.get('sec-fetch-dest')?.toLowerCase();
  const secFetchMode = request.headers.get('sec-fetch-mode')?.toLowerCase();
  const accept = request.headers.get('accept');
  if (secFetchDest !== undefined) {
    if (secFetchDest === 'document') return true;
    return (
      NESTED_DOCUMENT_DESTINATIONS.has(secFetchDest) &&
      secFetchMode === 'navigate' &&
      accept !== null &&
      accept.toLowerCase().includes('text/html')
    );
  }
  if (secFetchMode === 'navigate') return true;
  if (accept !== null) {
    return accept.toLowerCase().includes('text/html');
  }
  return (
    pathname === '/' ||
    pathname.endsWith('/') ||
    pathname.toLowerCase().endsWith('.html')
  );
}

function deriveFallbackHeadersPrefixes(
  headersPrefix: string | undefined,
  manifestPath: string | undefined
): string[] {
  const prefixes = new Set<string>([DEFAULT_HEADERS_PREFIX]);
  if (headersPrefix) {
    prefixes.add(stripTrailingSlashes(headersPrefix) || DEFAULT_HEADERS_PREFIX);
  }
  if (manifestPath) {
    const normalized = manifestPath.startsWith('/')
      ? manifestPath
      : `/${manifestPath}`;
    const lastSlash = normalized.lastIndexOf('/');
    if (lastSlash > 0) {
      prefixes.add(normalized.slice(0, lastSlash));
    }
  }
  return [...prefixes];
}

function manifestHasFile(manifest: GTSpliceManifest, file: string): boolean {
  return (
    manifest.passthroughChunks.includes(file) ||
    Object.hasOwn(manifest.chunks, file)
  );
}

/** Where `manifest` serves `file` for `locale`, translated or passed through. */
function currentCanonicalUrl(
  manifest: GTSpliceManifest,
  locale: string,
  file: string
): string | undefined {
  let hash: string | undefined;
  if (Object.hasOwn(manifest.chunks, file)) {
    const { locales } = manifest.chunks[file];
    hash = Object.hasOwn(locales, locale) ? locales[locale].hash : undefined;
  } else if (manifest.passthroughChunks.includes(file)) {
    hash = getLocaleHash(manifest, locale);
  }
  return hash === undefined
    ? undefined
    : `${manifest.chunkPrefix}/${locale}/${hash}${file}`;
}

function underBasePath(basePath: string, location: string): string {
  const base = stripSlashes(basePath);
  return base === '' ? location : `/${base}/${stripLeadingSlashes(location)}`;
}

async function readText(asset: AssetBody | null): Promise<string | null> {
  if (!asset) return null;
  return new Response(asset.body).text();
}

export type InternalGTEdgeHandler = {
  /** `basePath` is the path the app is mounted at, which the handler prefixes to the redirects it builds. */
  handle(
    request: Request,
    ctx?: GTEdgeHandleContext,
    basePath?: string
  ): Promise<Response | null>;
  /** Answers 404 when the target is in the private headers directory, without routing it. */
  rejectPrivateTarget(url: URL, rawTarget: string): Promise<Response | null>;
};

export function createGTEdgeHandler(
  options: GTEdgeHandlerOptions
): GTEdgeHandler {
  const internal = createInternalGTEdgeHandler(options);
  return { handle: (request, ctx) => internal.handle(request, ctx) };
}

export function createInternalGTEdgeHandler(
  options: GTEdgeHandlerOptions
): InternalGTEdgeHandler {
  const plugins: GTEdgePlugin[] = [...(options.plugins ?? [])];
  if (options.hooks) plugins.push({ name: 'hooks', ...options.hooks });
  const runner = createPluginRunner(plugins);

  const store: AssetStore = plugins.reduce<AssetStore>(
    (current, plugin) =>
      plugin.wrapStore ? plugin.wrapStore(current) : current,
    options.store
  );
  const baseCache: CacheStore =
    options.cache === false || options.cache === undefined
      ? new NoopCache()
      : options.cache;
  const cache: CacheStore = plugins.reduce<CacheStore>(
    (current, plugin) =>
      plugin.wrapCache ? plugin.wrapCache(current) : current,
    baseCache
  );
  let fallbackNamespace: string | undefined;
  const resolveCacheNamespace = (): string => {
    if (options.cacheNamespace !== undefined) return options.cacheNamespace;
    fallbackNamespace ??= crypto.randomUUID();
    return fallbackNamespace;
  };
  const cachingEnabled =
    !(baseCache instanceof NoopCache) ||
    plugins.some((plugin) => plugin.wrapCache !== undefined);

  const manifestSource =
    options.manifest ?? manifestFromStore(store, options.manifestPath);
  const loadManifest = async (): Promise<GTSpliceManifest> =>
    typeof manifestSource === 'function' ? manifestSource() : manifestSource;
  const loadPreviousManifests = async (): Promise<
    readonly GTSpliceManifest[]
  > => {
    const previous = options.previousManifests;
    if (previous === undefined) return [];
    return typeof previous === 'function' ? previous() : previous;
  };

  const resolvers = new WeakMap<GTSpliceManifest, LocaleResolver>();
  const resolverFor = (manifest: GTSpliceManifest): LocaleResolver => {
    if (options.resolveLocale) return options.resolveLocale;
    let resolver = resolvers.get(manifest);
    if (!resolver) {
      resolver = createDefaultLocaleResolver(manifest);
      resolvers.set(manifest, resolver);
    }
    return resolver;
  };

  const readFallback = async (path: string): Promise<AssetBody | null> =>
    store.getFallbackAsset ? store.getFallbackAsset(path) : null;

  const readChunk = async (
    path: string,
    isPrevious: boolean
  ): Promise<AssetBody | null> => {
    if (isPrevious) {
      return (await readFallback(path)) ?? store.getChunk(path);
    }
    return (await store.getChunk(path)) ?? readFallback(path);
  };

  const readHeader = async (
    path: string,
    isPrevious: boolean
  ): Promise<string | null> => {
    if (isPrevious) {
      return (
        (await readText(await readFallback(path))) ?? store.getHeader(path)
      );
    }
    return (await store.getHeader(path)) ?? readText(await readFallback(path));
  };

  const internalHeader = options.internalHeader ?? INTERNAL_FETCH_HEADER;
  const fallbackHeadersPrefixes = deriveFallbackHeadersPrefixes(
    options.headersPrefix,
    options.manifestPath
  );

  const isInternalRequest = (request: Request): boolean => {
    const secret = options.internalSecret;
    if (!secret) return false;
    const provided = request.headers.get(internalHeader);
    return provided !== null && constantTimeEqual(provided, secret);
  };

  const finalize = (
    headers: Headers,
    headersEvent: GTEdgeHeadersEvent,
    requestEvent: GTEdgeRequestEvent
  ): Headers => {
    runner.rewriteHeaders(headers, headersEvent, requestEvent);
    return headers;
  };

  const fallbackResponse = (
    body: ReadableStream<Uint8Array>,
    request: Request,
    route: ChunkRoute,
    requestEvent: GTEdgeRequestEvent
  ): Response => {
    const headers = finalize(
      new Headers({
        'Content-Type': JS_CONTENT_TYPE,
        'Cache-Control': NO_STORE_CACHE_CONTROL,
        'CDN-Cache-Control': NO_STORE_CACHE_CONTROL,
        'X-Content-Type-Options': 'nosniff',
        'x-gt-edge': 'fallback',
      }),
      {
        request,
        kind: 'fallback',
        locale: route.locale,
        file: route.file,
        spliced: false,
      },
      requestEvent
    );
    if (request.method === 'HEAD') {
      cancelBody(body);
      return new Response(null, { status: 200, headers });
    }
    return new Response(body, { status: 200, headers });
  };

  const handleChunk = async (
    route: ChunkRoute,
    requestEvent: GTEdgeRequestEvent,
    ctx: GTEdgeHandleContext | undefined
  ): Promise<Response> => {
    const { request, manifest } = requestEvent;
    const chunkManifest = route.manifest;
    const cacheKey = `/${encodeURIComponent(resolveCacheNamespace())}${manifest.chunkPrefix}/${route.locale}/${route.hash}${encodePathSegments(route.file)}`;
    const etag = `"gt-${route.locale}-${route.hash}"`;

    if (etagMatches(request.headers.get('if-none-match'), etag)) {
      return new Response(null, {
        status: 304,
        headers: finalize(
          new Headers({
            ETag: etag,
            'Cache-Control': IMMUTABLE_CACHE_CONTROL,
            'CDN-Cache-Control': IMMUTABLE_CACHE_CONTROL,
          }),
          { request, kind: 'chunk', locale: route.locale, file: route.file },
          requestEvent
        ),
      });
    }

    const chunkEvent: GTEdgeChunkEvent = {
      ...requestEvent,
      locale: route.locale,
      hash: route.hash,
      file: route.file,
      headerFile: route.headerFile,
      cacheKey,
      isPrevious: route.isPrevious,
    };

    let cached: Response | undefined;
    try {
      cached = await cache.match(cacheKey, request);
    } catch (error) {
      runner.reportError(error, requestEvent);
    }
    if (cached) {
      await runner.observe('onCacheHit', chunkEvent, requestEvent);
      const headers = finalize(
        new Headers(cached.headers),
        {
          request,
          kind: 'chunk',
          locale: route.locale,
          file: route.file,
          spliced: true,
        },
        requestEvent
      );
      if (request.method === 'HEAD') {
        cancelBody(cached.body);
        return new Response(null, { status: cached.status, headers });
      }
      return new Response(cached.body, { status: cached.status, headers });
    }
    await runner.observe('onCacheMiss', chunkEvent, requestEvent);

    const chunk = await readChunk(route.file, route.isPrevious);
    if (!chunk) {
      return (
        (await runner.onMissingAsset({
          ...requestEvent,
          assetKind: 'chunk',
          path: route.file,
          locale: route.locale,
        })) ?? plainResponse(404, 'Not Found')
      );
    }

    let header: string | null = null;
    try {
      header = await readHeader(route.headerFile, route.isPrevious);
    } catch (error) {
      runner.reportError(error, requestEvent);
    }
    if (header === null) {
      const replacement = await runner.onMissingAsset({
        ...requestEvent,
        assetKind: 'header',
        path: route.headerFile,
        locale: route.locale,
      });
      if (replacement) {
        cancelBody(chunk.body);
        return replacement;
      }
      await runner.observe(
        'onAfterSplice',
        {
          ...chunkEvent,
          durationMs: 0,
          spliced: false,
          error: new Error(`Header file ${route.headerFile} was not found.`),
        },
        requestEvent
      );
      return fallbackResponse(chunk.body, request, route, requestEvent);
    }

    const liveSwitch = chunkManifest.liveSwitch;
    const chunkId = route.chunk.id;
    const wrapper: SlotWrapperParts | undefined =
      liveSwitch && chunkId !== undefined
        ? {
            prefix: `${liveSwitch.callee}(${JSON.stringify(chunkId)},${JSON.stringify(route.locale)},`,
            suffix: ')',
          }
        : undefined;

    await runner.observe('onBeforeSplice', chunkEvent, requestEvent);
    const startedAt = performance.now();
    const result = await spliceChunkStream(chunk.body, header, {
      headerDeclaration: chunkManifest.headerDeclaration,
      headerLocation: chunkManifest.headerLocation,
      maxHeaderBytes: options.maxHeaderBytes,
      onError: 'fallback',
      wrapper,
    });
    const afterEvent: GTEdgeAfterSpliceEvent = {
      ...chunkEvent,
      durationMs: performance.now() - startedAt,
      spliced: result.spliced,
    };
    if (result.error !== undefined) afterEvent.error = result.error;
    await runner.observe('onAfterSplice', afterEvent, requestEvent);

    if (!result.spliced) {
      runner.reportError(
        result.error ?? new Error(`Splicing ${route.file} failed.`),
        requestEvent
      );
      return fallbackResponse(result.stream, request, route, requestEvent);
    }

    const headers = new Headers({
      'Content-Type': JS_CONTENT_TYPE,
      'Cache-Control': IMMUTABLE_CACHE_CONTROL,
      'CDN-Cache-Control': IMMUTABLE_CACHE_CONTROL,
      ETag: etag,
      'X-Content-Type-Options': 'nosniff',
    });

    let body: ReadableStream<Uint8Array> = result.stream;
    if (cachingEnabled) {
      const [responseBranch, cacheBranch] = body.tee();
      body = responseBranch;
      const pending = cache
        .put(
          cacheKey,
          new Response(cacheBranch, {
            status: 200,
            headers: new Headers(headers),
          }),
          ctx
        )
        .catch((error: unknown) => runner.reportError(error, requestEvent));
      ctx?.waitUntil?.(pending);
    }

    finalize(
      headers,
      {
        request,
        kind: 'chunk',
        locale: route.locale,
        file: route.file,
        spliced: true,
      },
      requestEvent
    );

    if (request.method === 'HEAD') {
      cancelBody(body);
      return new Response(null, { status: 200, headers });
    }
    return new Response(body, { status: 200, headers });
  };

  const handlePassthrough = async (
    route: PassthroughRoute,
    requestEvent: GTEdgeRequestEvent,
    previousManifests: readonly GTSpliceManifest[],
    basePath: string
  ): Promise<Response> => {
    const { request, manifest } = requestEvent;
    const etag = `"gt-${route.locale}-${route.hash}"`;
    const headersEvent: GTEdgeHeadersEvent = {
      request,
      kind: 'passthrough',
      locale: route.locale,
      file: route.file,
      spliced: false,
    };
    const missing = async (): Promise<Response> =>
      (await runner.onMissingAsset({
        ...requestEvent,
        assetKind: 'chunk',
        path: route.file,
        locale: route.locale,
      })) ?? plainResponse(404, 'Not Found');
    const redirectToCurrent = async (): Promise<Response> => {
      const canonical = currentCanonicalUrl(manifest, route.locale, route.file);
      if (canonical === undefined) return missing();
      return new Response(null, {
        status: 302,
        headers: finalize(
          new Headers({
            Location: underBasePath(basePath, canonical),
            'Cache-Control': STALE_REDIRECT_CACHE_CONTROL,
          }),
          {
            request,
            kind: 'redirect',
            locale: route.locale,
            file: route.file,
          },
          requestEvent
        ),
      });
    };
    // A fallback store looks assets up by path alone, so it cannot tell which build owns a path when retained releases disagree on its content identity
    const previousOwners = route.isPrevious
      ? previousManifests.filter((previous) =>
          manifestHasFile(previous, route.file)
        )
      : [];
    const conflictingPreviousOwner = previousOwners.some(
      (previous) =>
        !previous.passthroughChunks.includes(route.file) ||
        getLocaleHash(previous, route.locale) !== route.hash
    );
    if (conflictingPreviousOwner) return redirectToCurrent();
    const sharedWithCurrent =
      previousOwners.length > 0 && manifestHasFile(manifest, route.file);
    if (
      !sharedWithCurrent &&
      etagMatches(request.headers.get('if-none-match'), etag)
    ) {
      return new Response(null, {
        status: 304,
        headers: finalize(
          new Headers({
            ETag: etag,
            'Cache-Control': IMMUTABLE_CACHE_CONTROL,
            'CDN-Cache-Control': IMMUTABLE_CACHE_CONTROL,
          }),
          headersEvent,
          requestEvent
        ),
      });
    }
    const chunk = sharedWithCurrent
      ? await readFallback(route.file)
      : await readChunk(route.file, route.isPrevious);
    if (!chunk) return sharedWithCurrent ? redirectToCurrent() : missing();
    if (
      sharedWithCurrent &&
      etagMatches(request.headers.get('if-none-match'), etag)
    ) {
      cancelBody(chunk.body);
      return new Response(null, {
        status: 304,
        headers: finalize(
          new Headers({
            ETag: etag,
            'Cache-Control': IMMUTABLE_CACHE_CONTROL,
            'CDN-Cache-Control': IMMUTABLE_CACHE_CONTROL,
          }),
          headersEvent,
          requestEvent
        ),
      });
    }
    const headers = finalize(
      new Headers({
        'Content-Type': JS_CONTENT_TYPE,
        'Cache-Control': IMMUTABLE_CACHE_CONTROL,
        'CDN-Cache-Control': IMMUTABLE_CACHE_CONTROL,
        ETag: etag,
        'X-Content-Type-Options': 'nosniff',
      }),
      headersEvent,
      requestEvent
    );
    if (request.method === 'HEAD') {
      cancelBody(chunk.body);
      return new Response(null, { status: 200, headers });
    }
    return new Response(chunk.body, { status: 200, headers });
  };

  const slotsResponse = (
    body: string,
    cacheControl: string,
    request: Request,
    headersEvent: GTEdgeHeadersEvent,
    requestEvent: GTEdgeRequestEvent
  ): Response => {
    const headers = finalize(
      new Headers({
        'Content-Type': JSON_CONTENT_TYPE,
        'Cache-Control': cacheControl,
        'X-Content-Type-Options': 'nosniff',
      }),
      headersEvent,
      requestEvent
    );
    return new Response(request.method === 'HEAD' ? null : body, {
      status: 200,
      headers,
    });
  };

  const missingSlots = async (
    requestEvent: GTEdgeRequestEvent,
    path: string,
    locale: string
  ): Promise<Response> =>
    (await runner.onMissingAsset({
      ...requestEvent,
      assetKind: 'slot',
      path,
      locale,
    })) ??
    plainResponse(404, 'Not Found', { 'x-gt-edge-error': 'missing-slots' });

  const malformedSlots = (
    requestEvent: GTEdgeRequestEvent,
    error: GTSpliceError
  ): Response => {
    runner.reportError(error, requestEvent);
    return plainResponse(500, 'Internal Server Error', {
      'x-gt-edge-error': 'malformed-slots',
    });
  };

  const handleSlot = async (
    route: SlotRoute,
    requestEvent: GTEdgeRequestEvent
  ): Promise<Response> => {
    const header = await readHeader(route.headerFile, route.isPrevious);
    if (header === null) {
      return missingSlots(requestEvent, route.headerFile, route.locale);
    }
    const slots = slotsJson(header);
    if (!slots.ok) return malformedSlots(requestEvent, slots.error);
    const liveSwitch =
      route.manifest.liveSwitch ?? requestEvent.manifest.liveSwitch;
    return slotsResponse(
      slots.json,
      liveSwitch ? liveSwitch.slotsCacheControl : NO_STORE_CACHE_CONTROL,
      requestEvent.request,
      { request: requestEvent.request, kind: 'slot', locale: route.locale },
      requestEvent
    );
  };

  const handleBatch = async (
    route: BatchRoute,
    requestEvent: GTEdgeRequestEvent
  ): Promise<Response> => {
    const headers = await Promise.all(
      route.entries.map((entry) =>
        readHeader(entry.headerFile, entry.isPrevious)
      )
    );
    const parts: string[] = [];
    for (let i = 0; i < route.entries.length; i++) {
      const entry = route.entries[i]!;
      const header = headers[i];
      if (header === null || header === undefined) {
        return missingSlots(requestEvent, entry.headerFile, route.locale);
      }
      const slots = slotsJson(header);
      if (!slots.ok) return malformedSlots(requestEvent, slots.error);
      parts.push(`${JSON.stringify(entry.id)}:${slots.json}`);
    }
    const liveSwitch = route.manifest.liveSwitch;
    return slotsResponse(
      `{"locale":${JSON.stringify(route.locale)},"slots":{${parts.join(',')}}}`,
      liveSwitch ? liveSwitch.slotsCacheControl : NO_STORE_CACHE_CONTROL,
      requestEvent.request,
      { request: requestEvent.request, kind: 'batch', locale: route.locale },
      requestEvent
    );
  };

  const handleDocument = async (
    requestEvent: GTEdgeRequestEvent
  ): Promise<Response | null> => {
    const { request, manifest } = requestEvent;
    const i18nDisabled = isI18nDisabled(request, manifest);
    const resolution: LocaleResolution = i18nDisabled
      ? { vary: ['Cookie'] }
      : normalizeLocaleResolution(resolverFor(manifest)(request, manifest));
    const locale = resolution.locale ?? manifest.defaultLocale;
    const documentPath = Object.hasOwn(manifest.documents, locale)
      ? manifest.documents[locale]
      : Object.hasOwn(manifest.documents, manifest.defaultLocale)
        ? manifest.documents[manifest.defaultLocale]
        : undefined;
    if (documentPath === undefined) return null;
    const document = await store.getDocument(documentPath);
    if (!document) {
      return (
        (await runner.onMissingAsset({
          ...requestEvent,
          assetKind: 'document',
          path: documentPath,
          locale,
        })) ?? null
      );
    }
    const headers = new Headers({
      'Content-Type': HTML_CONTENT_TYPE,
      'Cache-Control': i18nDisabled
        ? PRIVATE_DOCUMENT_CACHE_CONTROL
        : DOCUMENT_CACHE_CONTROL,
      'X-Content-Type-Options': 'nosniff',
    });
    const vary = [...new Set(resolution.vary ?? [])];
    if (
      manifest.enableI18nCookieName !== null &&
      !vary.some((header) => header.toLowerCase() === 'cookie')
    ) {
      vary.push('Cookie');
    }
    if (vary.length > 0) headers.set('Vary', vary.join(', '));
    finalize(headers, { request, kind: 'document', locale }, requestEvent);
    if (request.method === 'HEAD') {
      cancelBody(document.body);
      return new Response(null, { status: 200, headers });
    }
    return new Response(document.body, { status: 200, headers });
  };

  const handleRoutes = async (
    requestEvent: GTEdgeRequestEvent,
    previousManifests: readonly GTSpliceManifest[],
    ctx: GTEdgeHandleContext | undefined,
    basePath: string
  ): Promise<Response | null> => {
    const { request, url, manifest } = requestEvent;

    const chunkRoute = matchChunkRequest(
      manifest,
      url.pathname,
      previousManifests
    );
    if (chunkRoute.kind === 'invalid') {
      return plainResponse(chunkRoute.status, statusText(chunkRoute.status));
    }
    if (chunkRoute.kind !== 'pass') {
      if (!isReadMethod(request.method)) return methodNotAllowed();
      if (chunkRoute.kind === 'sourcemap') {
        return new Response(null, {
          status: 302,
          headers: finalize(
            new Headers({
              Location: underBasePath(basePath, chunkRoute.englishMapPath),
              'Cache-Control': IMMUTABLE_CACHE_CONTROL,
            }),
            { request, kind: 'redirect', locale: chunkRoute.locale },
            requestEvent
          ),
        });
      }
      if (chunkRoute.kind === 'stale-hash') {
        return new Response(null, {
          status: 302,
          headers: finalize(
            new Headers({
              Location: underBasePath(basePath, chunkRoute.canonicalUrl),
              'Cache-Control': STALE_REDIRECT_CACHE_CONTROL,
            }),
            {
              request,
              kind: 'redirect',
              locale: chunkRoute.locale,
              file: chunkRoute.file,
            },
            requestEvent
          ),
        });
      }
      if (chunkRoute.kind === 'passthrough') {
        return handlePassthrough(
          chunkRoute,
          requestEvent,
          previousManifests,
          basePath
        );
      }
      return handleChunk(chunkRoute, requestEvent, ctx);
    }

    if (manifest.liveSwitch) {
      const slotsRoute = matchSlotsRequest(
        manifest,
        `${url.pathname}${url.search}`,
        previousManifests
      );
      if (slotsRoute.kind !== 'pass') {
        if (!isReadMethod(request.method)) return methodNotAllowed();
        if (slotsRoute.kind === 'invalid') {
          return plainResponse(
            slotsRoute.status,
            statusText(slotsRoute.status),
            slotsRoute.errorCode
              ? { 'x-gt-edge-error': slotsRoute.errorCode }
              : {}
          );
        }
        return slotsRoute.kind === 'slot'
          ? handleSlot(slotsRoute, requestEvent)
          : handleBatch(slotsRoute, requestEvent);
      }
    }

    if (
      (options.documents === 'spa' || options.documents === true) &&
      isReadMethod(request.method) &&
      isDocumentRequest(request, url.pathname) &&
      !targetsAnyPrefix(url, requestEvent.rawTarget, gtPrefixes(manifest))
    ) {
      return handleDocument(requestEvent);
    }

    return null;
  };

  const targetsPrivateHeaders = (
    url: URL,
    rawTarget: string,
    prefixes: readonly string[]
  ): boolean =>
    prefixes.some(
      (prefix) =>
        isPrivateHeadersPath(rawTarget, prefix) ||
        isPrivateHeadersPath(url.pathname, prefix)
    );

  const loadManifests = async (): Promise<
    | {
        ok: true;
        manifest: GTSpliceManifest;
        previous: readonly GTSpliceManifest[];
      }
    | { ok: false }
  > => {
    const [current, previous] = await Promise.allSettled([
      loadManifest(),
      loadPreviousManifests(),
    ]);
    if (current.status === 'rejected') {
      runner.reportError(current.reason, undefined);
      return { ok: false };
    }
    if (previous.status === 'rejected') {
      runner.reportError(previous.reason, undefined);
      return { ok: true, manifest: current.value, previous: [] };
    }
    return { ok: true, manifest: current.value, previous: previous.value };
  };

  const rejectPrivateTarget = async (
    url: URL,
    rawTarget: string
  ): Promise<Response | null> => {
    let prefixes = fallbackHeadersPrefixes;
    try {
      prefixes = [(await loadManifest()).headersPrefix];
    } catch (error) {
      runner.reportError(error, undefined);
    }
    return targetsPrivateHeaders(url, rawTarget, prefixes)
      ? plainResponse(404, 'Not Found')
      : null;
  };

  const handle: InternalGTEdgeHandler['handle'] = async (
    request,
    ctx,
    basePath = ''
  ) => {
    if (isInternalRequest(request)) return null;

    const url = new URL(request.url);
    const rawTarget = ctx?.rawTarget ?? requestTargetFromUrl(request.url);

    const loaded = await loadManifests();
    if (!loaded.ok) {
      if (targetsPrivateHeaders(url, rawTarget, fallbackHeadersPrefixes)) {
        return plainResponse(404, 'Not Found');
      }
      if (targetsAnyPrefix(url, rawTarget, [DEFAULT_CHUNK_PREFIX])) {
        return plainResponse(503, 'Service Unavailable');
      }
      return null;
    }
    const { manifest, previous: previousManifests } = loaded;

    if (targetsPrivateHeaders(url, rawTarget, [manifest.headersPrefix])) {
      return plainResponse(404, 'Not Found');
    }

    if (
      !validateRawPathTarget(rawTarget).ok &&
      targetsAnyPrefix(url, rawTarget, gtPrefixes(manifest))
    ) {
      return plainResponse(400, 'Bad Request');
    }

    const requestEvent: GTEdgeRequestEvent = {
      request,
      rawTarget,
      url,
      manifest,
    };
    try {
      const shortCircuit = await runner.onRequest(requestEvent);
      if (shortCircuit) return shortCircuit;
      return await handleRoutes(requestEvent, previousManifests, ctx, basePath);
    } catch (error) {
      runner.reportError(error, requestEvent);
      return plainResponse(500, 'Internal Server Error');
    }
  };

  return { handle, rejectPrivateTarget };
}

function gtPrefixes(manifest: GTSpliceManifest): string[] {
  const prefixes = [manifest.chunkPrefix];
  if (manifest.liveSwitch) {
    prefixes.push(
      manifest.liveSwitch.slotsPrefix,
      manifest.liveSwitch.switchPath
    );
  }
  return prefixes;
}

export function createGTEdge(options: GTEdgeHandlerOptions): GTEdgeHandler {
  return createGTEdgeHandler(options);
}
