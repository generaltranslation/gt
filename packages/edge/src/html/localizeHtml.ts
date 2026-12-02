import { PRIVATE_DOCUMENT_CACHE_CONTROL } from '../core/constants.js';
import { isHtmlContentType } from '../core/contentType.js';
import { getLocaleHash } from '../core/routing.js';
import { isWhitespace, stripSlashes } from '../core/slashes.js';
import type { GTSpliceManifest, LocaleResolver } from '../core/types.js';
import {
  isI18nDisabled,
  localeFromPathname,
  normalizeLocaleResolution,
} from '../locale/resolveLocale.js';
import {
  LiveSwitchInjector,
  renderLiveSwitchScript,
} from './liveSwitchScript.js';

export type LocalizeHtmlOptions = {
  /** The Vite `base` that a document's asset URLs start with. Defaults to `/`. */
  base?: string;
  /** Explicit CSP nonce for the injected live-switch `<script>` tag. */
  cspNonce?: string;
  /** Fetch per-chunk slot JSON files under `slotsPrefix` directly instead of calling `switchPath`. */
  staticSlots?: boolean;
};

export type LocalizeDocumentOptions = LocalizeHtmlOptions & {
  /** Names a document's locale. Defaults to the locale prefix of the path under `base`. */
  resolveLocale?: LocaleResolver;
  /** Receives why a document was left on the default-locale chunks, once per manifest. */
  onError?: (error: unknown) => void;
};

type LocalizedUrls = {
  urls: ReadonlyMap<string, string>;
  /** The length of the longest URL in `urls`, past which a quoted string cannot be one. */
  longest: number;
};

const urlMaps = new WeakMap<GTSpliceManifest, Map<string, LocalizedUrls>>();
const reportedManifests = new WeakSet<GTSpliceManifest>();
const reportedEncodingManifests = new WeakSet<GTSpliceManifest>();

const QUOTE_CHARS = new Set([34, 39, 96]);
const LESS_THAN = 60;
const GREATER_THAN = 62;
const BACKSLASH = 92;
const SLASH = 47;
const QUESTION_MARK = 63;
const NUMBER_SIGN = 35;

function normalizeBase(base: string | undefined): string {
  const trimmed = stripSlashes(base ?? '');
  return trimmed === '' ? '/' : `/${trimmed}/`;
}

/** Each chunk URL a document can write, mapped to its copy in `locale`. */
function localizedUrls(
  manifest: GTSpliceManifest,
  locale: string,
  base: string
): LocalizedUrls {
  let byKey = urlMaps.get(manifest);
  if (byKey === undefined) {
    byKey = new Map();
    urlMaps.set(manifest, byKey);
  }
  const key = `${locale}\n${base}`;
  const cached = byKey.get(key);
  if (cached !== undefined) return cached;
  const urls = new Map<string, string>();
  let longest = 0;
  const set = (url: string, localized: string) => {
    urls.set(url, localized);
    longest = Math.max(longest, url.length);
  };
  const add = (file: string, hash: string) => {
    const localized = `${manifest.chunkPrefix}/${locale}/${hash}${file}`;
    set(file, localized);
    if (base !== '/') set(`${base}${file.slice(1)}`, localized);
  };
  if (locale !== manifest.defaultLocale) {
    for (const [file, chunk] of Object.entries(manifest.chunks)) {
      const entry = Object.hasOwn(chunk.locales, locale)
        ? chunk.locales[locale]
        : undefined;
      if (entry !== undefined) add(file, entry.hash);
    }
    const localeHash = getLocaleHash(manifest, locale);
    if (localeHash !== undefined) {
      for (const file of manifest.passthroughChunks) add(file, localeHash);
    }
  }
  const result = { urls, longest };
  byKey.set(key, result);
  return result;
}

/**
 * The URL `locale` loads a default-locale chunk from: the chunk's localized
 * copy under `chunkPrefix`, or `assetPath` unchanged when the manifest has
 * none for it. A query or fragment is kept.
 */
export function localizeAssetUrl(
  manifest: GTSpliceManifest,
  locale: string,
  assetPath: string,
  options: LocalizeHtmlOptions = {}
): string {
  const suffixStart = assetPath.search(/[?#]/);
  const pathname =
    suffixStart === -1 ? assetPath : assetPath.slice(0, suffixStart);
  const suffix = suffixStart === -1 ? '' : assetPath.slice(suffixStart);
  const localized = localizedUrls(
    manifest,
    locale,
    normalizeBase(options.base)
  ).urls.get(pathname);
  return localized === undefined ? assetPath : localized + suffix;
}

function endsCandidate(code: number): boolean {
  return (
    QUOTE_CHARS.has(code) ||
    code === LESS_THAN ||
    code === GREATER_THAN ||
    code === BACKSLASH ||
    isWhitespace(code)
  );
}

/**
 * Rewrites each quoted root-relative chunk URL, such as `"/assets/app.js?v=1"`,
 * in text written piece by piece: a quoted string is held only while it can
 * still be a URL, so a URL split between pieces is rewritten whole.
 */
class QuotedUrlRewriter {
  private quote = -1;
  private held = '';
  private pathEnd = -1;

  constructor(private readonly target: LocalizedUrls) {}

  write(text: string): string {
    let output = '';
    let index = 0;
    while (index < text.length) {
      if (this.quote === -1) {
        const start = index;
        while (index < text.length && !QUOTE_CHARS.has(text.charCodeAt(index)))
          index++;
        output += text.slice(start, index);
        if (index === text.length) break;
        this.open(text.charCodeAt(index));
        index++;
        continue;
      }
      const code = text.charCodeAt(index);
      if (code === this.quote) {
        output += this.close();
        index++;
        continue;
      }
      if (endsCandidate(code) || (this.held === '' && code !== SLASH)) {
        // The character can open the next quoted string, so it is read again
        output += this.release();
        continue;
      }
      if (
        this.pathEnd === -1 &&
        (code === QUESTION_MARK || code === NUMBER_SIGN)
      ) {
        this.pathEnd = this.held.length;
      }
      this.held += text[index];
      index++;
      if (this.pathEnd === -1 && this.held.length > this.target.longest) {
        output += this.release();
      }
    }
    return output;
  }

  end(): string {
    return this.quote === -1 ? '' : this.release();
  }

  private open(quote: number): void {
    this.quote = quote;
    this.held = '';
    this.pathEnd = -1;
  }

  private release(): string {
    const released = String.fromCharCode(this.quote) + this.held;
    this.quote = -1;
    this.held = '';
    return released;
  }

  private close(): string {
    const quote = String.fromCharCode(this.quote);
    const pathname =
      this.pathEnd === -1 ? this.held : this.held.slice(0, this.pathEnd);
    const localized = this.target.urls.get(pathname);
    const contents =
      localized === undefined
        ? this.held
        : localized + this.held.slice(pathname.length);
    this.quote = -1;
    this.held = '';
    return quote + contents + quote;
  }
}

function rewrite(html: string, target: LocalizedUrls): string {
  if (target.urls.size === 0) return html;
  const rewriter = new QuotedUrlRewriter(target);
  return rewriter.write(html) + rewriter.end();
}

function createLiveSwitchInjector(
  manifest: GTSpliceManifest,
  locale: string,
  target: LocalizedUrls,
  options: LocalizeHtmlOptions
): LiveSwitchInjector | null {
  const liveSwitch = manifest.liveSwitch;
  if (liveSwitch === null) return null;
  const scriptLocale =
    locale === manifest.defaultLocale || target.urls.size > 0
      ? locale
      : manifest.defaultLocale;
  return new LiveSwitchInjector(
    (nonce) =>
      renderLiveSwitchScript(liveSwitch, scriptLocale, {
        defaultLocale: manifest.defaultLocale,
        cspNonce: nonce,
        staticSlots: options.staticSlots,
        cookieName: manifest.cookieName,
        enableI18nCookieName: manifest.enableI18nCookieName,
      }),
    options.cspNonce
  );
}

/**
 * Points every quoted chunk URL in a server-rendered document at its copy in
 * `locale`: `<script src>`, `<link rel="modulepreload">`, inline dynamic imports
 * and the router state a framework inlines, so the page and
 * the chunks it loads later read the locale's messages.
 */
export function rewriteSsrAssetTags(
  html: string,
  manifest: GTSpliceManifest,
  locale: string,
  options: LocalizeHtmlOptions = {}
): string {
  const target = localizedUrls(manifest, locale, normalizeBase(options.base));
  const rewritten = rewrite(html, target);
  const injector = createLiveSwitchInjector(manifest, locale, target, options);
  if (injector === null) return rewritten;
  return injector.write(rewritten) + injector.end();
}

type HtmlCompressionFormat = 'gzip' | 'deflate' | 'brotli';
type HtmlContentEncoding = 'identity' | HtmlCompressionFormat | 'unsupported';

const decompressionSupport = new WeakMap<
  object,
  Map<HtmlCompressionFormat, boolean>
>();
const compressionSupport = new WeakMap<
  object,
  Map<HtmlCompressionFormat, boolean>
>();

function probeStreamSupport(
  ctor: unknown,
  cache: WeakMap<object, Map<HtmlCompressionFormat, boolean>>,
  format: HtmlCompressionFormat
): boolean {
  if (typeof ctor !== 'function') return false;
  let byFormat = cache.get(ctor);
  if (byFormat === undefined) {
    byFormat = new Map();
    cache.set(ctor, byFormat);
  }
  const cached = byFormat.get(format);
  if (cached !== undefined) return cached;
  let supported = false;
  try {
    new (ctor as new (format: string) => unknown)(format);
    supported = true;
  } catch {
    supported = false;
  }
  byFormat.set(format, supported);
  return supported;
}

function supportsDecompression(format: HtmlCompressionFormat): boolean {
  return probeStreamSupport(
    typeof DecompressionStream === 'function' ? DecompressionStream : undefined,
    decompressionSupport,
    format
  );
}

function supportsCompression(format: HtmlCompressionFormat): boolean {
  return probeStreamSupport(
    typeof CompressionStream === 'function' ? CompressionStream : undefined,
    compressionSupport,
    format
  );
}

function getHtmlContentEncoding(response: Response): HtmlContentEncoding {
  const encoding = response.headers.get('content-encoding');
  if (encoding === null) return 'identity';
  const normalized = encoding.trim().toLowerCase();
  if (normalized === '' || normalized === 'identity') return 'identity';
  let format: HtmlCompressionFormat;
  if (normalized === 'gzip' || normalized === 'x-gzip') {
    format = 'gzip';
  } else if (normalized === 'deflate') {
    format = 'deflate';
  } else if (normalized === 'br') {
    format = 'brotli';
  } else {
    return 'unsupported';
  }
  return supportsDecompression(format) ? format : 'unsupported';
}

function concatBytes(chunks: readonly Uint8Array[], total: number): Uint8Array {
  if (chunks.length === 0) return new Uint8Array(0);
  if (chunks.length === 1) return chunks[0];
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

function classifyStreamFormat(
  bytes: Uint8Array,
  format: HtmlCompressionFormat,
  isEof: boolean
): 'compressed' | 'plain' | 'need-more' {
  if (bytes.byteLength === 0) return isEof ? 'plain' : 'need-more';
  if (format === 'gzip') {
    if (bytes[0] !== 0x1f) return 'plain';
    if (bytes.byteLength < 2) return isEof ? 'plain' : 'need-more';
    return bytes[1] === 0x8b ? 'compressed' : 'plain';
  }
  if (format === 'deflate') {
    if ((bytes[0] & 0x0f) !== 8 || bytes[0] >> 4 > 7) return 'plain';
    if (bytes.byteLength < 2) return isEof ? 'plain' : 'need-more';
    return ((bytes[0] << 8) | bytes[1]) % 31 === 0 ? 'compressed' : 'plain';
  }
  let offset = 0;
  if (bytes[0] === 0xef) {
    if (bytes.byteLength < 3) return isEof ? 'compressed' : 'need-more';
    if (bytes[1] === 0xbb && bytes[2] === 0xbf) {
      offset = 3;
    } else {
      return 'compressed';
    }
  }
  while (offset < bytes.byteLength && isWhitespace(bytes[offset])) {
    offset++;
  }
  if (offset === bytes.byteLength) {
    return isEof || bytes.byteLength >= 64 ? 'plain' : 'need-more';
  }
  if (bytes[offset] !== LESS_THAN) return 'compressed';
  if (offset + 1 >= bytes.byteLength) return isEof ? 'compressed' : 'need-more';
  const next = bytes[offset + 1];
  const startsTag =
    next === 33 ||
    next === 63 ||
    (next >= 65 && next <= 90) ||
    (next >= 97 && next <= 122);
  if (!startsTag) return 'compressed';
  for (let i = offset; i < bytes.byteLength; i++) {
    const b = bytes[i];
    if (b < 0x09 || (b >= 0x0e && b <= 0x1f)) return 'compressed';
  }
  return 'plain';
}

/**
 * Streams a response body whose `Content-Encoding` header names `format`,
 * skipping decompression when the bytes are already decoded (such as a body
 * forwarded from `fetch()`).
 */
function maybeDecompressStream(
  source: ReadableStream<Uint8Array>,
  format: HtmlCompressionFormat
): ReadableStream<Uint8Array> {
  const reader = source.getReader();
  let mode: 'peeking' | 'plain' | 'decompressing' = 'peeking';
  let peekChunks: Uint8Array[] = [];
  let peekBytes = 0;
  let decompReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let decompWriter: WritableStreamDefaultWriter<Uint8Array> | null = null;
  let pumpPromise: Promise<void> | null = null;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (mode === 'peeking') {
        while (true) {
          const { done, value } = await reader.read();
          if (!done && value !== undefined && value.byteLength > 0) {
            peekChunks.push(value);
            peekBytes += value.byteLength;
          }
          const combined = concatBytes(peekChunks, peekBytes);
          const verdict = classifyStreamFormat(combined, format, done);
          if (verdict === 'need-more' && !done) continue;

          peekChunks = [];
          peekBytes = 0;

          if (verdict === 'compressed') {
            mode = 'decompressing';
            const decomp = new DecompressionStream(
              format as CompressionFormat
            ) as unknown as TransformStream<Uint8Array, Uint8Array>;
            decompReader = decomp.readable.getReader();
            decompWriter = decomp.writable.getWriter();
            const writer = decompWriter;
            pumpPromise = (async () => {
              try {
                if (combined.byteLength > 0) {
                  await writer.write(combined);
                }
                if (!done) {
                  while (true) {
                    const next = await reader.read();
                    if (next.done) break;
                    if (next.value !== undefined && next.value.byteLength > 0) {
                      await writer.write(next.value);
                    }
                  }
                }
                await writer.close();
              } catch (error) {
                await writer.abort(error).catch(() => {});
              }
            })();
            break;
          }

          mode = 'plain';
          if (combined.byteLength > 0) {
            controller.enqueue(combined);
            if (done) controller.close();
            return;
          }
          if (done) {
            controller.close();
            return;
          }
          break;
        }
      }

      if (mode === 'plain') {
        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            controller.close();
            return;
          }
          if (value !== undefined && value.byteLength > 0) {
            controller.enqueue(value);
            return;
          }
        }
      }

      while (true) {
        const { done, value } = await decompReader!.read();
        if (done) {
          await pumpPromise;
          controller.close();
          return;
        }
        if (value !== undefined && value.byteLength > 0) {
          controller.enqueue(value);
          return;
        }
      }
    },
    async cancel(reason) {
      await reader.cancel(reason).catch(() => {});
      await decompReader?.cancel(reason).catch(() => {});
      await decompWriter?.abort(reason).catch(() => {});
    },
  });
}

function isRewritableHtml(
  response: Response,
  encoding: HtmlContentEncoding = getHtmlContentEncoding(response)
): boolean {
  return (
    response.body !== null &&
    response.status !== 204 &&
    response.status !== 304 &&
    isHtmlContentType(response.headers.get('content-type')) &&
    encoding !== 'unsupported'
  );
}

function mergeVary(headers: Headers, vary: readonly string[]): void {
  const names = (headers.get('vary') ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  const seen = new Set(names.map((name) => name.toLowerCase()));
  for (const name of vary) {
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  headers.set('vary', names.join(', '));
}

/** `response` with the headers the enable-i18n cookie needs, its body left as it is. */
function withCookieHeaders(
  request: Request,
  response: Response,
  manifest: GTSpliceManifest
): Response {
  if (manifest.enableI18nCookieName === null) return response;
  const headers = new Headers(response.headers);
  mergeVary(headers, ['Cookie']);
  if (isI18nDisabled(request, manifest)) {
    headers.set('cache-control', PRIVATE_DOCUMENT_CACHE_CONTROL);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function withVary(response: Response, vary: readonly string[]): Response {
  if (vary.length === 0) return response;
  const headers = new Headers(response.headers);
  mergeVary(headers, vary);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * A server-rendered HTML response whose chunk URLs load `locale`'s copies,
 * rewritten as it streams (including `gzip`, `deflate`, and `br` responses
 * when the runtime supports them). Responses with unsupported encodings or no
 * body are returned unchanged. A path-routed document varies by its URL alone,
 * so no `Vary` header is added unless `vary` names one.
 */
export function wrapHtmlResponse(
  response: Response,
  manifest: GTSpliceManifest,
  locale: string,
  options: LocalizeHtmlOptions & { vary?: readonly string[] } = {}
): Response {
  const target = localizedUrls(manifest, locale, normalizeBase(options.base));
  const injector = createLiveSwitchInjector(manifest, locale, target, options);
  const encoding = getHtmlContentEncoding(response);
  if (
    encoding === 'unsupported' ||
    (target.urls.size === 0 && injector === null) ||
    !isRewritableHtml(response, encoding)
  ) {
    return response;
  }
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const rewriter = target.urls.size > 0 ? new QuotedUrlRewriter(target) : null;
  let source: ReadableStream<Uint8Array> = response.body!;
  if (encoding !== 'identity') {
    source = maybeDecompressStream(source, encoding);
  }
  let body: ReadableStream<Uint8Array> = source.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(piece, controller) {
        let text = decoder.decode(piece, { stream: true });
        if (rewriter !== null) text = rewriter.write(text);
        if (injector !== null) text = injector.write(text);
        if (text !== '') controller.enqueue(encoder.encode(text));
      },
      flush(controller) {
        let text = decoder.decode();
        if (rewriter !== null) text = rewriter.write(text) + rewriter.end();
        if (injector !== null) text = injector.write(text) + injector.end();
        if (text !== '') controller.enqueue(encoder.encode(text));
      },
    })
  );
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('etag');
  if (encoding !== 'identity') {
    if (supportsCompression(encoding)) {
      body = body.pipeThrough(
        new CompressionStream(
          encoding as CompressionFormat
        ) as unknown as ReadableWritablePair<Uint8Array, Uint8Array>
      );
    } else {
      headers.delete('content-encoding');
    }
  }
  if (options.vary !== undefined && options.vary.length > 0) {
    mergeVary(headers, options.vary);
  }
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function pathLocaleResolver(base: string): LocaleResolver {
  return (request, manifest) => {
    const { pathname } = new URL(request.url);
    const underBase =
      base !== '/' &&
      (pathname === base.slice(0, -1) || pathname.startsWith(base));
    return localeFromPathname(
      underBase ? pathname.slice(base.length - 1) || '/' : pathname,
      manifest
    );
  };
}

function createSharedHashError(locale: string): Error {
  return new Error(
    `gt-edge: left a "${locale}" document on the default-locale chunks, because its chunks do not share one hash. Build with delivery { hashStrategy: 'locale' }, so the chunks a localized chunk imports resolve under its prefix.`
  );
}

function createUnsupportedEncodingError(encoding: string): Error {
  return new Error(
    `gt-edge: left a "${encoding}" HTML response unmodified, because this runtime cannot stream-decompress "${encoding}" to inject the live-switch runtime.`
  );
}

/**
 * Rewrites a document `request` rendered for a locale other than the default
 * one, which `resolveLocale` (by default the locale prefix of the path under
 * `base`) names. Every rewritable document carries the resolution's `Vary`.
 * When the manifest names an enable-i18n cookie, every HTML response, even an
 * unsupported-encoding or `HEAD` one, varies on `Cookie`, and one whose request
 * turned i18n off is left on the default-locale chunks and kept out of shared
 * caches.
 */
export function localizeDocumentResponse(
  request: Request,
  response: Response,
  manifest: GTSpliceManifest,
  {
    resolveLocale,
    base,
    onError,
    cspNonce,
    staticSlots,
  }: LocalizeDocumentOptions = {}
): Response {
  if (!isHtmlContentType(response.headers.get('content-type'))) return response;
  const encoding = getHtmlContentEncoding(response);
  if (request.method === 'HEAD' || !isRewritableHtml(response, encoding)) {
    if (
      manifest.liveSwitch !== null &&
      encoding === 'unsupported' &&
      !reportedEncodingManifests.has(manifest)
    ) {
      reportedEncodingManifests.add(manifest);
      try {
        onError?.(
          createUnsupportedEncodingError(
            response.headers.get('content-encoding') ?? 'unknown'
          )
        );
      } catch {
        // An observational hook must never break the page.
      }
    }
    return withCookieHeaders(request, response, manifest);
  }
  if (isI18nDisabled(request, manifest)) {
    const withHeaders = withCookieHeaders(request, response, manifest);
    if (manifest.liveSwitch === null) return withHeaders;
    return wrapHtmlResponse(withHeaders, manifest, manifest.defaultLocale, {
      base,
      cspNonce,
      staticSlots,
    });
  }
  const cookieVary = manifest.enableI18nCookieName === null ? [] : ['Cookie'];
  const normalizedBase = normalizeBase(base);
  const resolution = normalizeLocaleResolution(
    (resolveLocale ?? pathLocaleResolver(normalizedBase))(request, manifest)
  );
  const vary = [...(resolution.vary ?? []), ...cookieVary];
  const locale = resolution.locale;
  if (
    locale === undefined ||
    locale === manifest.defaultLocale ||
    !manifest.locales.includes(locale) ||
    localizedUrls(manifest, locale, normalizedBase).urls.size === 0
  ) {
    if (manifest.liveSwitch !== null) {
      return wrapHtmlResponse(response, manifest, manifest.defaultLocale, {
        base,
        vary,
        cspNonce,
        staticSlots,
      });
    }
    return withVary(response, vary);
  }
  if (getLocaleHash(manifest, locale) === undefined) {
    if (!reportedManifests.has(manifest)) {
      reportedManifests.add(manifest);
      try {
        onError?.(createSharedHashError(locale));
      } catch {
        // An observational hook must never break the page.
      }
    }
    if (manifest.liveSwitch !== null) {
      return wrapHtmlResponse(response, manifest, manifest.defaultLocale, {
        base,
        vary,
        cspNonce,
        staticSlots,
      });
    }
    return withVary(response, vary);
  }
  return wrapHtmlResponse(response, manifest, locale, {
    base,
    vary,
    cspNonce,
    staticSlots,
  });
}
