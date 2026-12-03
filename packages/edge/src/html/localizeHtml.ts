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
  /** Initialize the document as a prerendered static page (syncing the locale cookie and `window.__gtL`). */
  staticDocument?: boolean;
  /**
   * Whether responses carrying `Content-Encoding: gzip | deflate | br` already
   * have a decoded body. Defaults to automatic detection (`response.url !== ''`
   * for `fetch()` responses, except `deflate` on Cloudflare Workers where
   * `fetch()` leaves `deflate` encoded). Pass a boolean or a per-response
   * predicate `(response, encoding) => boolean | undefined` when upstream
   * responses differ by encoding or middleware copies `fetch()` bodies.
   */
  decodedBody?:
    | boolean
    | ((
        response: Response,
        encoding: 'gzip' | 'deflate' | 'br'
      ) => boolean | undefined);
};

export type LocalizeDocumentOptions = LocalizeHtmlOptions & {
  /** Names a document's locale. Defaults to the locale prefix of the path under `base`. */
  resolveLocale?: LocaleResolver;
  /** Receives why a document was left on the default-locale chunks, once per manifest. */
  onError?: (error: unknown) => void;
};

type LocalizedUrls = {
  urls: ReadonlyMap<string, string>;
  /** URLs whose bytes differ per locale (translated chunks); passthrough chunks keep identical bytes and SRI hashes. */
  translatedUrls: ReadonlySet<string>;
  /** All URL spellings (`file` and `${base}${file}`) referring to the same chunk. */
  aliases: ReadonlyMap<string, readonly string[]>;
  /** The length of the longest URL in `urls`, past which a quoted string cannot be one. */
  longest: number;
};

const urlMaps = new WeakMap<GTSpliceManifest, Map<string, LocalizedUrls>>();
const reportedManifests = new WeakSet<GTSpliceManifest>();
const reportedEncodingManifests = new WeakSet<GTSpliceManifest>();
const reportedSriManifests = new WeakSet<GTSpliceManifest>();

const QUOTE_CHARS = new Set([34, 39, 96]);
const DOUBLE_QUOTE = 34;
const SINGLE_QUOTE = 39;
const EQUALS = 61;
const LESS_THAN = 60;
const GREATER_THAN = 62;
const BACKSLASH = 92;
const SLASH = 47;
const QUESTION_MARK = 63;
const NUMBER_SIGN = 35;
const MAX_TAG_BUFFER = 16384;
const INTEGRITY_HINT = /integrity/i;
const UTF8_COMPATIBLE_CHARSETS = new Set([
  'utf-8',
  'utf8',
  'us-ascii',
  'ascii',
]);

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
  const translatedUrls = new Set<string>();
  const aliases = new Map<string, readonly string[]>();
  let longest = 0;
  const set = (url: string, localized: string) => {
    urls.set(url, localized);
    longest = Math.max(longest, url.length);
  };
  const add = (file: string, hash: string, translated: boolean) => {
    const localized = `${manifest.chunkPrefix}/${locale}/${hash}${file}`;
    const spellings = base !== '/' ? [file, `${base}${file.slice(1)}`] : [file];
    for (const spelling of spellings) {
      set(spelling, localized);
      aliases.set(spelling, spellings);
      if (translated) translatedUrls.add(spelling);
    }
  };
  if (locale !== manifest.defaultLocale) {
    for (const [file, chunk] of Object.entries(manifest.chunks)) {
      const entry = Object.hasOwn(chunk.locales, locale)
        ? chunk.locales[locale]
        : undefined;
      if (entry !== undefined) add(file, entry.hash, true);
    }
    const localeHash = getLocaleHash(manifest, locale);
    if (localeHash !== undefined) {
      for (const file of manifest.passthroughChunks) {
        add(file, localeHash, false);
      }
    }
  }
  const result = { urls, translatedUrls, aliases, longest };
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

  constructor(
    private readonly target: LocalizedUrls,
    private readonly skippedUrls?: ReadonlySet<string>
  ) {}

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
    const localized = this.skippedUrls?.has(pathname)
      ? undefined
      : this.target.urls.get(pathname);
    const contents =
      localized === undefined
        ? this.held
        : localized + this.held.slice(pathname.length);
    this.quote = -1;
    this.held = '';
    return quote + contents + quote;
  }
}

type ParsedAssetStartTag = {
  tagName: 'script' | 'link';
  selfClosing: boolean;
  hasIntegrity: boolean;
  urlAttrValue: string | null;
};

function isTagBoundary(code: number): boolean {
  return code === GREATER_THAN || code === SLASH || isWhitespace(code);
}

function isAttrNameEnd(code: number): boolean {
  return (
    isWhitespace(code) ||
    code === EQUALS ||
    code === GREATER_THAN ||
    code === SLASH
  );
}

function parseAssetStartTag(tag: string): ParsedAssetStartTag | null {
  let index = 1;
  while (index < tag.length && !isTagBoundary(tag.charCodeAt(index))) {
    index++;
  }
  if (index >= tag.length) return null;
  const tagName = tag.slice(1, index).toLowerCase() as 'script' | 'link';
  const urlAttrName = tagName === 'script' ? 'src' : 'href';
  let seenIntegrity = false;
  let hasIntegrity = false;
  let urlAttrValue: string | null = null;

  while (index < tag.length) {
    let sawSlash = false;
    while (index < tag.length) {
      const code = tag.charCodeAt(index);
      if (isWhitespace(code)) {
        index++;
        continue;
      }
      if (code === SLASH) {
        sawSlash = true;
        index++;
        continue;
      }
      break;
    }
    if (index >= tag.length) return null;
    if (tag.charCodeAt(index) === GREATER_THAN) {
      return {
        tagName,
        selfClosing: sawSlash,
        hasIntegrity,
        urlAttrValue,
      };
    }
    const attrStart = index;
    while (index < tag.length && !isAttrNameEnd(tag.charCodeAt(index))) {
      index++;
    }
    if (index >= tag.length) return null;
    const attrName = tag.slice(attrStart, index).toLowerCase();
    while (index < tag.length && isWhitespace(tag.charCodeAt(index))) {
      index++;
    }
    if (index >= tag.length) return null;
    if (tag.charCodeAt(index) !== EQUALS) {
      if (attrName === 'integrity' && !seenIntegrity) {
        seenIntegrity = true;
      }
      continue;
    }
    index++;
    while (index < tag.length && isWhitespace(tag.charCodeAt(index))) {
      index++;
    }
    if (index >= tag.length) return null;
    const quote = tag.charCodeAt(index);
    let attrValue: string;
    if (quote === DOUBLE_QUOTE || quote === SINGLE_QUOTE) {
      index++;
      const closeIndex = tag.indexOf(quote === DOUBLE_QUOTE ? '"' : "'", index);
      if (closeIndex === -1) return null;
      attrValue = tag.slice(index, closeIndex);
      index = closeIndex + 1;
    } else {
      const valueStart = index;
      while (
        index < tag.length &&
        !isWhitespace(tag.charCodeAt(index)) &&
        tag.charCodeAt(index) !== GREATER_THAN
      ) {
        index++;
      }
      if (index >= tag.length) return null;
      attrValue = tag.slice(valueStart, index);
    }
    if (attrName === 'integrity' && !seenIntegrity) {
      seenIntegrity = true;
      if (attrValue.trim().length > 0) {
        hasIntegrity = true;
      }
    } else if (attrName === urlAttrName && urlAttrValue === null) {
      urlAttrValue = attrValue;
    }
  }
  return null;
}

type HtmlRewriterMode =
  | 'html'
  | 'comment'
  | 'tag'
  | 'script_body'
  | 'script_end_tag';

class HtmlUrlRewriter {
  private readonly quoted: QuotedUrlRewriter;
  private readonly skippedUrls = new Set<string>();
  private mode: HtmlRewriterMode = 'html';
  private pending = '';
  private tagBuffer = '';

  constructor(
    private readonly target: LocalizedUrls,
    private readonly onSriSkipped?: (
      tagName: 'script' | 'link',
      assetUrl: string
    ) => void
  ) {
    this.quoted = new QuotedUrlRewriter(target, this.skippedUrls);
  }

  private markSriSkipped(
    tagName: 'script' | 'link',
    assetUrl: string,
    pathname: string
  ): void {
    const spellings = this.target.aliases.get(pathname);
    if (spellings !== undefined) {
      for (const spelling of spellings) this.skippedUrls.add(spelling);
    } else {
      this.skippedUrls.add(pathname);
    }
    this.onSriSkipped?.(tagName, assetUrl);
  }

  private prescanSriTags(html: string): void {
    let index = 0;
    while (index < html.length) {
      const lt = html.indexOf('<', index);
      if (lt === -1) break;
      if (html.startsWith('<!--', lt)) {
        const close = html.indexOf('-->', lt + 4);
        if (close === -1) break;
        index = close + 3;
        continue;
      }
      const rem = html.slice(lt, lt + 8).toLowerCase();
      const isScript =
        rem.length >= 8 &&
        rem.startsWith('<script') &&
        isTagBoundary(rem.charCodeAt(7));
      const isLink =
        !isScript &&
        rem.length >= 6 &&
        rem.startsWith('<link') &&
        isTagBoundary(rem.charCodeAt(5));
      if (!isScript && !isLink) {
        index = lt + 1;
        continue;
      }
      let gt = html.indexOf('>', lt + (isScript ? 7 : 5));
      let parsed: ParsedAssetStartTag | null = null;
      while (gt !== -1 && gt - lt < MAX_TAG_BUFFER) {
        parsed = parseAssetStartTag(html.slice(lt, gt + 1));
        if (parsed !== null) break;
        gt = html.indexOf('>', gt + 1);
      }
      if (parsed === null || gt === -1) {
        index = lt + 1;
        continue;
      }
      if (parsed.hasIntegrity && parsed.urlAttrValue !== null) {
        const suffixStart = parsed.urlAttrValue.search(/[?#]/);
        const pathname =
          suffixStart === -1
            ? parsed.urlAttrValue
            : parsed.urlAttrValue.slice(0, suffixStart);
        if (this.target.translatedUrls.has(pathname)) {
          this.markSriSkipped(parsed.tagName, parsed.urlAttrValue, pathname);
        }
      }
      index = gt + 1;
      if (parsed.tagName === 'script' && !parsed.selfClosing) {
        const lower = html.toLowerCase();
        let search = index;
        let closed = false;
        while (search < lower.length) {
          const endIdx = lower.indexOf('</script', search);
          if (endIdx === -1) break;
          const boundaryPos = endIdx + 8;
          if (
            boundaryPos < html.length &&
            isTagBoundary(html.charCodeAt(boundaryPos))
          ) {
            const endGt = html.indexOf('>', boundaryPos);
            index = endGt === -1 ? html.length : endGt + 1;
            closed = true;
            break;
          }
          search = endIdx + 8;
        }
        if (!closed) break;
      }
    }
  }

  write(text: string): string {
    if (text === '') return '';
    const input = this.pending !== '' ? this.pending + text : text;
    this.pending = '';
    if (
      this.mode === 'html' &&
      this.target.translatedUrls.size > 0 &&
      INTEGRITY_HINT.test(input)
    ) {
      this.prescanSriTags(input);
    }
    let output = '';
    let index = 0;

    while (index < input.length) {
      if (this.mode === 'html') {
        const lt = input.indexOf('<', index);
        if (lt === -1) {
          output += this.quoted.write(input.slice(index));
          break;
        }
        if (lt > index) {
          output += this.quoted.write(input.slice(index, lt));
          index = lt;
        }
        const rem = input.slice(index, index + 8);
        const lower = rem.toLowerCase();
        if (rem.startsWith('<!--')) {
          output += this.quoted.write('<!--');
          index += 4;
          this.mode = 'comment';
          continue;
        }
        if (rem.length < 4 && '<!--'.startsWith(rem)) {
          this.pending = input.slice(index);
          break;
        }
        if (
          rem.length >= 8 &&
          lower.startsWith('<script') &&
          isTagBoundary(rem.charCodeAt(7))
        ) {
          output += this.quoted.end();
          this.tagBuffer = input.slice(index, index + 7);
          index += 7;
          this.mode = 'tag';
          continue;
        }
        if (
          rem.length < 8 &&
          (rem.length <= 7
            ? '<script'.startsWith(lower)
            : lower.startsWith('<script'))
        ) {
          this.pending = input.slice(index);
          break;
        }
        if (
          rem.length >= 6 &&
          lower.startsWith('<link') &&
          isTagBoundary(rem.charCodeAt(5))
        ) {
          output += this.quoted.end();
          this.tagBuffer = input.slice(index, index + 5);
          index += 5;
          this.mode = 'tag';
          continue;
        }
        if (
          rem.length < 6 &&
          (rem.length <= 5
            ? '<link'.startsWith(lower)
            : lower.startsWith('<link'))
        ) {
          this.pending = input.slice(index);
          break;
        }
        output += this.quoted.write('<');
        index++;
        continue;
      }

      if (this.mode === 'comment') {
        const close = input.indexOf('-->', index);
        if (close !== -1) {
          output += this.quoted.write(input.slice(index, close + 3));
          index = close + 3;
          this.mode = 'html';
          continue;
        }
        let hold = 0;
        if (input.endsWith('--') && input.length - index >= 2) hold = 2;
        else if (input.endsWith('-') && input.length - index >= 1) hold = 1;
        const emitEnd = input.length - hold;
        if (emitEnd > index) {
          output += this.quoted.write(input.slice(index, emitEnd));
        }
        if (hold > 0) {
          this.pending = input.slice(emitEnd);
        }
        break;
      }

      if (this.mode === 'tag') {
        const gt = input.indexOf('>', index);
        if (gt === -1) {
          this.tagBuffer += input.slice(index);
          if (this.tagBuffer.length >= MAX_TAG_BUFFER) {
            output += this.quoted.write(this.tagBuffer);
            this.tagBuffer = '';
            this.mode = 'html';
          }
          break;
        }
        this.tagBuffer += input.slice(index, gt + 1);
        index = gt + 1;
        const parsed = parseAssetStartTag(this.tagBuffer);
        if (parsed === null) {
          if (this.tagBuffer.length >= MAX_TAG_BUFFER) {
            output += this.quoted.write(this.tagBuffer);
            this.tagBuffer = '';
            this.mode = 'html';
          }
          continue;
        }
        const tag = this.tagBuffer;
        this.tagBuffer = '';
        if (parsed.hasIntegrity && parsed.urlAttrValue !== null) {
          const suffixStart = parsed.urlAttrValue.search(/[?#]/);
          const pathname =
            suffixStart === -1
              ? parsed.urlAttrValue
              : parsed.urlAttrValue.slice(0, suffixStart);
          if (this.target.translatedUrls.has(pathname)) {
            this.markSriSkipped(parsed.tagName, parsed.urlAttrValue, pathname);
            output += tag;
          } else {
            output += this.quoted.write(tag);
          }
        } else {
          output += this.quoted.write(tag);
        }
        this.mode =
          parsed.tagName === 'script' && !parsed.selfClosing
            ? 'script_body'
            : 'html';
        continue;
      }

      if (this.mode === 'script_body') {
        const lt = input.indexOf('<', index);
        if (lt === -1) {
          output += this.quoted.write(input.slice(index));
          break;
        }
        if (lt > index) {
          output += this.quoted.write(input.slice(index, lt));
          index = lt;
        }
        const rem = input.slice(index, index + 9);
        const lower = rem.toLowerCase();
        if (
          rem.length >= 9 &&
          lower.startsWith('</script') &&
          isTagBoundary(rem.charCodeAt(8))
        ) {
          output += this.quoted.write(rem);
          index += 9;
          this.mode =
            rem.charCodeAt(8) === GREATER_THAN ? 'html' : 'script_end_tag';
          continue;
        }
        if (rem.length < 9 && '</script'.startsWith(lower)) {
          this.pending = input.slice(index);
          break;
        }
        output += this.quoted.write('<');
        index++;
        continue;
      }

      const gt = input.indexOf('>', index);
      if (gt === -1) {
        output += this.quoted.write(input.slice(index));
        break;
      }
      output += this.quoted.write(input.slice(index, gt + 1));
      index = gt + 1;
      this.mode = 'html';
    }

    return output;
  }

  end(): string {
    let output = '';
    if (this.pending !== '') {
      output += this.quoted.write(this.pending);
      this.pending = '';
    }
    if (this.tagBuffer !== '') {
      output += this.quoted.write(this.tagBuffer);
      this.tagBuffer = '';
    }
    this.mode = 'html';
    output += this.quoted.end();
    return output;
  }
}

function createSriIntegrityError(
  tagName: 'script' | 'link',
  assetUrl: string
): Error {
  return new Error(
    `gt-edge: left <${tagName}> "${assetUrl}" on the default-locale chunk because it carries an "integrity" attribute. Rewriting its URL without recomputing SRI hashes would fail Subresource Integrity verification; remove the "integrity" attribute or recompute hashes for localized chunks.`
  );
}

function reportSriSkipped(
  manifest: GTSpliceManifest,
  onError: ((error: unknown) => void) | undefined,
  tagName: 'script' | 'link',
  assetUrl: string
): void {
  if (onError === undefined || reportedSriManifests.has(manifest)) return;
  reportedSriManifests.add(manifest);
  try {
    onError(createSriIntegrityError(tagName, assetUrl));
  } catch {
    // An observational hook must never break the page.
  }
}

function rewrite(
  html: string,
  manifest: GTSpliceManifest,
  target: LocalizedUrls,
  onError?: (error: unknown) => void
): string {
  if (target.urls.size === 0) return html;
  const rewriter = new HtmlUrlRewriter(target, (tagName, assetUrl) => {
    reportSriSkipped(manifest, onError, tagName, assetUrl);
  });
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
        staticDocument: options.staticDocument,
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
  options: LocalizeHtmlOptions & { onError?: (error: unknown) => void } = {}
): string {
  const target = localizedUrls(manifest, locale, normalizeBase(options.base));
  const rewritten = rewrite(html, manifest, target, options.onError);
  const injector = createLiveSwitchInjector(manifest, locale, target, options);
  if (injector === null) return rewritten;
  return injector.write(rewritten) + injector.end();
}

type HtmlCompressionFormat = 'gzip' | 'deflate' | 'brotli';
type HtmlContentEncoding =
  | 'identity'
  | 'decoded'
  | HtmlCompressionFormat
  | 'unsupported';

const decompressionSupport = new WeakMap<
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

const CSP_NONCE_PATTERN = /'nonce-([^'\s;,]+)'/i;

function extractCspNonceFromPolicy(policy: string): string | undefined {
  let scriptElemNonce: string | undefined;
  let scriptNonce: string | undefined;
  let defaultNonce: string | undefined;
  for (const rawDirective of policy.split(';')) {
    const trimmed = rawDirective.trim();
    if (trimmed === '') continue;
    const spaceIdx = trimmed.search(/\s/);
    if (spaceIdx === -1) continue;
    const name = trimmed.slice(0, spaceIdx).toLowerCase();
    if (
      name !== 'script-src-elem' &&
      name !== 'script-src' &&
      name !== 'default-src'
    ) {
      continue;
    }
    const match = CSP_NONCE_PATTERN.exec(trimmed.slice(spaceIdx + 1));
    if (!match) continue;
    if (name === 'script-src-elem' && scriptElemNonce === undefined) {
      scriptElemNonce = match[1];
    } else if (name === 'script-src' && scriptNonce === undefined) {
      scriptNonce = match[1];
    } else if (name === 'default-src' && defaultNonce === undefined) {
      defaultNonce = match[1];
    }
  }
  return scriptElemNonce ?? scriptNonce ?? defaultNonce;
}

function extractCspNonceFromHeaders(headers: Headers): string | undefined {
  for (const headerName of [
    'content-security-policy',
    'content-security-policy-report-only',
  ]) {
    const header = headers.get(headerName);
    if (!header) continue;
    for (const policy of header.split(',')) {
      const nonce = extractCspNonceFromPolicy(policy);
      if (nonce !== undefined) return nonce;
    }
  }
  return undefined;
}

function isCloudflareWorkersRuntime(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    navigator.userAgent === 'Cloudflare-Workers'
  );
}

function getHtmlContentEncoding(
  response: Response,
  decodedBody?: LocalizeHtmlOptions['decodedBody']
): HtmlContentEncoding {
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
  const canonicalEncoding: 'gzip' | 'deflate' | 'br' =
    format === 'brotli' ? 'br' : format;
  const resolved =
    typeof decodedBody === 'function'
      ? decodedBody(response, canonicalEncoding)
      : decodedBody;
  // Cloudflare Workers' fetch() auto-decodes gzip and br, but leaves deflate encoded.
  const autoDecoded =
    response.url !== '' &&
    !(format === 'deflate' && isCloudflareWorkersRuntime());
  if (resolved === true || (resolved !== false && autoDecoded)) {
    return 'decoded';
  }
  return supportsDecompression(format) ? format : 'unsupported';
}

function isUtf8CompatibleCharset(contentType: string | null): boolean {
  if (contentType === null) return true;
  const semicolon = contentType.indexOf(';');
  if (semicolon === -1) return true;
  for (const param of contentType.slice(semicolon + 1).split(';')) {
    const eq = param.indexOf('=');
    if (eq === -1) continue;
    if (param.slice(0, eq).trim().toLowerCase() !== 'charset') continue;
    let value = param.slice(eq + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1).trim();
    }
    if (value === '') continue;
    return UTF8_COMPATIBLE_CHARSETS.has(value.toLowerCase());
  }
  return true;
}

function isRewritableHtml(
  response: Response,
  encoding: HtmlContentEncoding = getHtmlContentEncoding(response),
  allowEmptyBody = false
): boolean {
  const contentType = response.headers.get('content-type');
  return (
    (allowEmptyBody || response.body !== null) &&
    response.status !== 204 &&
    response.status !== 304 &&
    isHtmlContentType(contentType) &&
    isUtf8CompatibleCharset(contentType) &&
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

/** `response` with the headers the enable-i18n cookie and locale resolver need, its body left as it is. */
function withCookieHeaders(
  request: Request,
  response: Response,
  manifest: GTSpliceManifest,
  stripDecoded = false,
  extraVary: readonly string[] = []
): Response {
  const needsCookieHeaders = manifest.enableI18nCookieName !== null;
  if (!needsCookieHeaders && !stripDecoded && extraVary.length === 0) {
    return response;
  }
  const headers = new Headers(response.headers);
  if (stripDecoded) {
    headers.delete('content-encoding');
    headers.delete('content-length');
    headers.delete('etag');
  }
  const vary = needsCookieHeaders ? [...extraVary, 'Cookie'] : extraVary;
  if (vary.length > 0) {
    mergeVary(headers, vary);
  }
  if (needsCookieHeaders && isI18nDisabled(request, manifest)) {
    headers.set('cache-control', PRIVATE_DOCUMENT_CACHE_CONTROL);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function withVary(
  response: Response,
  vary: readonly string[],
  stripDecoded = false
): Response {
  if (vary.length === 0 && !stripDecoded) return response;
  const headers = new Headers(response.headers);
  if (stripDecoded) {
    headers.delete('content-encoding');
    headers.delete('content-length');
    headers.delete('etag');
  }
  if (vary.length > 0) mergeVary(headers, vary);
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
  options: LocalizeHtmlOptions & {
    vary?: readonly string[];
    headOnly?: boolean;
    onError?: (error: unknown) => void;
  } = {}
): Response {
  const target = localizedUrls(manifest, locale, normalizeBase(options.base));
  const resolvedCspNonce =
    options.cspNonce ?? extractCspNonceFromHeaders(response.headers);
  const injector = createLiveSwitchInjector(manifest, locale, target, {
    ...options,
    cspNonce: resolvedCspNonce,
  });
  const encoding = getHtmlContentEncoding(response, options.decodedBody);
  const allowEmptyBody = Boolean(options.headOnly);
  if (
    encoding === 'unsupported' ||
    (target.urls.size === 0 && injector === null) ||
    !isRewritableHtml(response, encoding, allowEmptyBody)
  ) {
    return encoding === 'decoded' &&
      isHtmlContentType(response.headers.get('content-type')) &&
      response.status !== 204 &&
      response.status !== 304
      ? withVary(response, [], true)
      : response;
  }
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.delete('etag');
  if (encoding !== 'identity') {
    headers.delete('content-encoding');
  }
  if (options.vary !== undefined && options.vary.length > 0) {
    mergeVary(headers, options.vary);
  }
  if (response.body === null) {
    return new Response(null, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const rewriter =
    target.urls.size > 0
      ? new HtmlUrlRewriter(target, (tagName, assetUrl) => {
          reportSriSkipped(manifest, options.onError, tagName, assetUrl);
        })
      : null;
  let source: ReadableStream<Uint8Array> = response.body;
  if (encoding !== 'identity' && encoding !== 'decoded') {
    source = source.pipeThrough(
      new DecompressionStream(
        encoding as CompressionFormat
      ) as unknown as ReadableWritablePair<Uint8Array, Uint8Array>
    );
  }
  const body: ReadableStream<Uint8Array> = source.pipeThrough(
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
    decodedBody,
  }: LocalizeDocumentOptions = {}
): Response {
  if (!isHtmlContentType(response.headers.get('content-type'))) return response;
  const isHead = request.method === 'HEAD';
  const encoding = getHtmlContentEncoding(response, decodedBody);
  const stripDecoded = encoding === 'decoded';
  const resolvedDecodedBody = stripDecoded;
  const normalizedBase = normalizeBase(base);
  const resolution = normalizeLocaleResolution(
    (resolveLocale ?? pathLocaleResolver(normalizedBase))(request, manifest)
  );
  const resolverVary = resolution.vary ?? [];
  if (!isRewritableHtml(response, encoding, isHead)) {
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
    return withCookieHeaders(
      request,
      response,
      manifest,
      stripDecoded,
      resolverVary
    );
  }
  if (isI18nDisabled(request, manifest)) {
    if (manifest.liveSwitch === null) {
      return withCookieHeaders(
        request,
        response,
        manifest,
        stripDecoded,
        resolverVary
      );
    }
    return withCookieHeaders(
      request,
      wrapHtmlResponse(response, manifest, manifest.defaultLocale, {
        base,
        cspNonce,
        staticSlots,
        decodedBody: resolvedDecodedBody,
        headOnly: isHead,
      }),
      manifest,
      false,
      resolverVary
    );
  }
  const cookieVary = manifest.enableI18nCookieName === null ? [] : ['Cookie'];
  const vary = [...resolverVary, ...cookieVary];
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
        decodedBody: resolvedDecodedBody,
        headOnly: isHead,
      });
    }
    return withVary(response, vary, stripDecoded);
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
        decodedBody: resolvedDecodedBody,
        headOnly: isHead,
      });
    }
    return withVary(response, vary, stripDecoded);
  }
  return wrapHtmlResponse(response, manifest, locale, {
    base,
    vary,
    cspNonce,
    staticSlots,
    decodedBody: resolvedDecodedBody,
    headOnly: isHead,
    onError,
  });
}
