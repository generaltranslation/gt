import {
  DOCUMENT_CACHE_CONTROL,
  IMMUTABLE_CACHE_CONTROL,
  NO_STORE_CACHE_CONTROL,
  PRIVATE_DOCUMENT_CACHE_CONTROL,
  STALE_REDIRECT_CACHE_CONTROL,
  SWITCH_CACHE_CONTROL,
} from '../core/constants.js';
import {
  encodePathSegments,
  isDocumentNavigation,
  isUnderPrefix,
  matchChunkRequest,
  matchSwitchRequest,
} from '../core/routing.js';
import { GTSpliceError, parseSlotArray, spliceChunk } from '../core/splice.js';
import type {
  AssetBody,
  GTEdgeExecutionContext,
  GTEdgeHandler,
  GTEdgeHandlerOptions,
  GTSpliceManifest,
} from '../core/types.js';
import {
  createDefaultLocaleResolver,
  isI18nDisabled,
  normalizeLocaleResolution,
} from '../locale/resolveLocale.js';

const decoder = new TextDecoder();
const isRead = (m: string) => m === 'GET' || m === 'HEAD';

const textRes = (
  status: number,
  body: string,
  extra?: Record<string, string>
) =>
  new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': NO_STORE_CACHE_CONTROL,
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    },
  });

const notMod = (etag: string, cacheControl: string = IMMUTABLE_CACHE_CONTROL) =>
  new Response(null, {
    status: 304,
    headers: {
      ETag: etag,
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    },
  });

const ASSET_MIME: Record<string, string> = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
};

function guessAssetContentType(file: string): string {
  const dot = file.lastIndexOf('.');
  return (
    (dot === -1 ? undefined : ASSET_MIME[file.slice(dot).toLowerCase()]) ??
    'application/octet-stream'
  );
}

const etagMatches = (header: string | null, etag: string): boolean =>
  header !== null &&
  header.split(',').some((item) => {
    const v = item.trim();
    return v === '*' || (v.startsWith('W/') ? v.slice(2) : v) === etag;
  });

function hashTag(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, '0') +
    (h2 >>> 0).toString(16).padStart(8, '0')
  );
}

function mergeVary(
  headers: readonly string[] | undefined,
  includeCookie: boolean
): string | undefined {
  const out: string[] = [];
  const seen = new Set<string>();
  const all = includeCookie ? [...(headers ?? []), 'Cookie'] : (headers ?? []);
  for (const name of all) {
    const t = name.trim();
    const k = t.toLowerCase();
    if (k && !seen.has(k)) {
      seen.add(k);
      out.push(t);
    }
  }
  return out.length > 0 ? out.join(', ') : undefined;
}

const readText = async (asset: AssetBody | null): Promise<string | null> =>
  !asset
    ? null
    : typeof asset.body === 'string'
      ? asset.body
      : asset.body instanceof Uint8Array
        ? decoder.decode(asset.body)
        : new Response(asset.body).text();

const cancelBody = (body: AssetBody['body'] | null | undefined) => {
  if (body instanceof ReadableStream) body.cancel().catch(() => undefined);
};

export function createGTEdgeHandler(
  options: GTEdgeHandlerOptions
): GTEdgeHandler {
  const resolveLocale = options.resolveLocale ?? createDefaultLocaleResolver();
  const ns = options.cacheNamespace ?? 'gt-edge';

  async function handleSwitch(m: GTSpliceManifest, req: Request, url: URL) {
    if (!isRead(req.method))
      return textRes(405, 'Method Not Allowed', { Allow: 'GET, HEAD' });
    const match = matchSwitchRequest(m, url);
    if (match.kind !== 'switch') {
      const s = match.kind === 'invalid' ? match.status : 404;
      return textRes(s, s === 400 ? 'Bad Request' : 'Not Found');
    }
    const targets = match.chunks.map(({ chunk }) => ({
      chunk,
      entry: chunk.locales[match.locale] ?? chunk.locales[m.defaultLocale],
    }));
    if (targets.some((t) => !t.entry)) return textRes(404, 'Not Found');

    const etag = `"gt-sw-${match.locale}-${hashTag(targets.map((t) => `${t.chunk.id}:${t.entry!.hash}`).join('|'))}"`;
    if (etagMatches(req.headers.get('if-none-match'), etag))
      return notMod(etag, SWITCH_CACHE_CONTROL);

    const texts = await Promise.all(
      targets.map((t) =>
        options.store.get(t.entry!.headerFile, req).then(readText)
      )
    );
    const payload: Record<string, unknown[]> = Object.create(null);
    for (let i = 0; i < targets.length; i++) {
      const text = texts[i];
      if (text === null) return textRes(404, 'Not Found');
      try {
        payload[targets[i].chunk.id] = parseSlotArray(
          text,
          targets[i].chunk.slots
        ).slots;
      } catch (err) {
        if (err instanceof GTSpliceError)
          return textRes(500, 'Internal Server Error');
        throw err;
      }
    }
    return new Response(
      req.method === 'HEAD' ? null : JSON.stringify({ chunks: payload }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': SWITCH_CACHE_CONTROL,
          ETag: etag,
          'X-Content-Type-Options': 'nosniff',
        },
      }
    );
  }

  async function handleChunk(
    m: GTSpliceManifest,
    req: Request,
    raw: string,
    ctx?: GTEdgeExecutionContext
  ): Promise<Response | null> {
    const match = matchChunkRequest(m, raw);
    if (match.kind === 'pass') return null;
    if (!isRead(req.method))
      return textRes(405, 'Method Not Allowed', { Allow: 'GET, HEAD' });
    if (match.kind === 'invalid') {
      return textRes(
        match.status,
        match.status === 400 ? 'Bad Request' : 'Not Found'
      );
    }
    if (match.kind === 'stale-hash') {
      return new Response(null, {
        status: 302,
        headers: {
          Location: match.canonicalUrl,
          'Cache-Control': STALE_REDIRECT_CACHE_CONTROL,
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
    if (match.kind === 'asset') {
      const asset = await options.store.get(match.file, req);
      if (!asset) return textRes(404, 'Not Found');
      if (
        asset.etag &&
        etagMatches(req.headers.get('if-none-match'), asset.etag)
      ) {
        cancelBody(asset.body);
        return notMod(asset.etag, SWITCH_CACHE_CONTROL);
      }
      if (req.method === 'HEAD') cancelBody(asset.body);
      const headers = new Headers({
        'Content-Type': asset.contentType ?? guessAssetContentType(match.file),
        'Cache-Control': SWITCH_CACHE_CONTROL,
        'X-Content-Type-Options': 'nosniff',
      });
      if (asset.etag) headers.set('ETag', asset.etag);
      return new Response(
        req.method === 'HEAD' ? null : (asset.body as BodyInit),
        { status: 200, headers }
      );
    }

    const etag = `"gt-${match.locale}-${match.hash}"`;
    if (etagMatches(req.headers.get('if-none-match'), etag))
      return notMod(etag);

    const key = `${ns}/chunk/${match.locale}/${match.hash}${encodePathSegments(match.file)}`;
    if (options.cache) {
      const hit = await options.cache.get(key);
      if (hit) {
        if (req.method !== 'HEAD') return hit;
        cancelBody(hit.body);
        return new Response(null, { status: hit.status, headers: hit.headers });
      }
    }

    const [chunkText, headerText] = await Promise.all([
      options.store.get(match.file, req).then(readText),
      options.store.get(match.entry.headerFile, req).then(readText),
    ]);
    if (chunkText === null || headerText === null)
      return textRes(404, 'Not Found');

    let spliced: string;
    try {
      spliced = spliceChunk(chunkText, headerText, {
        declaration: m.headerDeclaration,
        callee: m.liveSwitch.callee,
        expectedSlots: match.chunk.slots,
        maxHeaderBytes: options.maxHeaderBytes,
      });
    } catch (err) {
      if (err instanceof GTSpliceError)
        return textRes(500, 'Internal Server Error');
      throw err;
    }

    const res = new Response(req.method === 'HEAD' ? null : spliced, {
      status: 200,
      headers: {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': IMMUTABLE_CACHE_CONTROL,
        ETag: etag,
        'X-Content-Type-Options': 'nosniff',
      },
    });
    if (options.cache && req.method === 'GET') {
      const write = options.cache.put(key, res.clone()).catch(() => undefined);
      if (ctx?.waitUntil) ctx.waitUntil(write);
      else await write;
    }
    return res;
  }

  async function handleDocument(
    m: GTSpliceManifest,
    req: Request,
    pathname: string
  ): Promise<Response | null> {
    if (
      !isRead(req.method) ||
      Object.keys(m.documents).length === 0 ||
      !isDocumentNavigation(req, pathname)
    ) {
      return null;
    }
    const disabled = isI18nDisabled(req, m);
    const res = disabled
      ? undefined
      : normalizeLocaleResolution(resolveLocale(req, m), m);
    const locale = disabled
      ? m.defaultLocale
      : (res?.locale ?? m.defaultLocale);
    const docPath = m.documents[locale] ?? m.documents[m.defaultLocale];
    const asset = docPath ? await options.store.get(docPath, req) : null;
    if (!asset) return null;
    if (req.method === 'HEAD') cancelBody(asset.body);

    const headers = new Headers({
      'Content-Type': asset.contentType ?? 'text/html; charset=utf-8',
      'Cache-Control': disabled
        ? PRIVATE_DOCUMENT_CACHE_CONTROL
        : DOCUMENT_CACHE_CONTROL,
      'X-Content-Type-Options': 'nosniff',
    });
    const vary = disabled
      ? 'Cookie'
      : mergeVary(res?.vary, m.enableI18nCookieName !== null);
    if (vary) headers.set('Vary', vary);
    if (!disabled && asset.etag) headers.set('ETag', asset.etag);
    return new Response(
      req.method === 'HEAD' ? null : (asset.body as BodyInit),
      {
        status: 200,
        headers,
      }
    );
  }

  return {
    async handle(request, ctx) {
      const m =
        typeof options.manifest === 'function'
          ? await options.manifest()
          : options.manifest;
      const url = new URL(request.url);
      const raw = ctx?.rawPathname ?? url.pathname;
      if (
        isUnderPrefix(raw, m.headersPrefix) ||
        isUnderPrefix(url.pathname, m.headersPrefix)
      ) {
        return textRes(404, 'Not Found');
      }
      if (url.pathname === m.liveSwitch.switchPath)
        return handleSwitch(m, request, url);
      return (
        (await handleChunk(m, request, raw, ctx)) ??
        handleDocument(m, request, url.pathname)
      );
    },
  };
}
