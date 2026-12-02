import { getLocaleHash } from '../core/routing.js';
import type {
  GTSpliceManifest,
  LocaleResolution,
  LocaleResolver,
} from '../core/types.js';
import { fromPathPrefix } from '../locale/resolveLocale.js';

export type LocalizeHtmlOptions = {
  /** The Vite `base` that a document's asset URLs start with. Defaults to `/`. */
  base?: string;
};

// A quoted root-relative JavaScript URL, as script tags, module preloads and inlined router state write it
const QUOTED_SCRIPT_URL =
  /(["'`])(\/[^"'`\s<>\\]{1,1024}?\.m?js)([?#][^"'`\s<>\\]*)?\1/g;
// A chunk URL can be split between two stream pieces only after its opening quote
const MAX_PENDING_URL = 2048;
const QUOTES = ['"', "'", '`'];

const urlMaps = new WeakMap<
  GTSpliceManifest,
  Map<string, Map<string, string>>
>();

function normalizeBase(base: string | undefined): string {
  if (base === undefined || base === '' || base === '/') return '/';
  const withLeading = base.startsWith('/') ? base : `/${base}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

/** Each chunk URL a document can write, mapped to its copy in `locale`. */
function localizedUrls(
  manifest: GTSpliceManifest,
  locale: string,
  base: string
): Map<string, string> {
  let byKey = urlMaps.get(manifest);
  if (byKey === undefined) {
    byKey = new Map();
    urlMaps.set(manifest, byKey);
  }
  const key = `${locale}\n${base}`;
  const cached = byKey.get(key);
  if (cached !== undefined) return cached;
  const urls = new Map<string, string>();
  const add = (file: string, hash: string) => {
    const localized = `${manifest.chunkPrefix}/${locale}/${hash}${file}`;
    urls.set(file, localized);
    if (base !== '/') urls.set(`${base}${file.slice(1)}`, localized);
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
  byKey.set(key, urls);
  return urls;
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
  ).get(pathname);
  return localized === undefined ? assetPath : localized + suffix;
}

function rewrite(html: string, urls: ReadonlyMap<string, string>): string {
  if (urls.size === 0) return html;
  return html.replace(
    QUOTED_SCRIPT_URL,
    (match, quote: string, pathname: string, suffix: string | undefined) => {
      const localized = urls.get(pathname);
      return localized === undefined
        ? match
        : `${quote}${localized}${suffix ?? ''}${quote}`;
    }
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
  return rewrite(
    html,
    localizedUrls(manifest, locale, normalizeBase(options.base))
  );
}

/**
 * Where the text of a stream piece can be rewritten up to: before its last
 * quote, unless a complete URL ends past it, since a URL split between two
 * pieces is still open there.
 */
function safeEnd(text: string): number {
  let lastQuote = -1;
  for (const quote of QUOTES) {
    lastQuote = Math.max(lastQuote, text.lastIndexOf(quote));
  }
  if (lastQuote === -1 || text.length - lastQuote > MAX_PENDING_URL) {
    return text.length;
  }
  let lastMatchEnd = 0;
  for (const match of text.matchAll(QUOTED_SCRIPT_URL)) {
    lastMatchEnd = match.index + match[0].length;
  }
  return lastMatchEnd > lastQuote ? text.length : lastQuote;
}

function isRewritableHtml(response: Response): boolean {
  const contentType = response.headers.get('content-type') ?? '';
  const encoding = response.headers.get('content-encoding');
  return (
    response.body !== null &&
    contentType.toLowerCase().includes('text/html') &&
    (encoding === null || encoding.toLowerCase() === 'identity')
  );
}

/**
 * A server-rendered HTML response whose chunk URLs load `locale`'s copies,
 * rewritten as it streams. Other responses, compressed ones included, are
 * returned unchanged. A path-routed document varies by its URL alone, so no
 * `Vary` header is added unless `vary` names one.
 */
export function wrapHtmlResponse(
  response: Response,
  manifest: GTSpliceManifest,
  locale: string,
  options: LocalizeHtmlOptions & { vary?: readonly string[] } = {}
): Response {
  const urls = localizedUrls(manifest, locale, normalizeBase(options.base));
  if (urls.size === 0 || !isRewritableHtml(response)) return response;
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let pending = '';
  const body = response.body!.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(piece, controller) {
        const text = pending + decoder.decode(piece, { stream: true });
        const end = safeEnd(text);
        pending = text.slice(end);
        if (end > 0) {
          controller.enqueue(encoder.encode(rewrite(text.slice(0, end), urls)));
        }
      },
      flush(controller) {
        const text = pending + decoder.decode();
        pending = '';
        if (text !== '')
          controller.enqueue(encoder.encode(rewrite(text, urls)));
      },
    })
  );
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('etag');
  if (options.vary !== undefined && options.vary.length > 0) {
    const existing = headers.get('vary');
    const names = new Set(
      (existing ?? '')
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean)
    );
    for (const name of options.vary) names.add(name);
    headers.set('vary', [...names].join(', '));
  }
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function normalizeResolution(
  result: string | undefined | LocaleResolution
): LocaleResolution {
  if (result === undefined) return {};
  if (typeof result === 'string') return { locale: result };
  return result;
}

/**
 * Rewrites a document `request` rendered for a locale other than the default
 * one, which `resolveLocale` (by default the path's locale prefix) names.
 */
export function localizeDocumentResponse(
  request: Request,
  response: Response,
  manifest: GTSpliceManifest,
  {
    resolveLocale = fromPathPrefix,
    base,
  }: LocalizeHtmlOptions & { resolveLocale?: LocaleResolver } = {}
): Response {
  if (request.method !== 'GET' || !isRewritableHtml(response)) return response;
  const resolution = normalizeResolution(resolveLocale(request, manifest));
  const locale = resolution.locale;
  if (
    locale === undefined ||
    locale === manifest.defaultLocale ||
    !manifest.locales.includes(locale)
  ) {
    return response;
  }
  return wrapHtmlResponse(response, manifest, locale, {
    base,
    vary: resolution.vary,
  });
}
