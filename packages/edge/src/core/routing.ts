import {
  DEFAULT_HEADERS_PREFIX,
  HASH_TOKEN_PATTERN,
  LOCALE_TOKEN_PATTERN,
} from './constants.js';
import { isWhitespace, trimEnd } from './slashes.js';
import type {
  GTChunkEntry,
  GTSpliceManifest,
  MatchChunkResult,
  MatchSlotsResult,
} from './types.js';

const ABSOLUTE_FORM = /^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/?#]*/;
const MALFORMED_PERCENT = /%(?![0-9A-Fa-f]{2})/;
const ENCODED_NUL = /%00/;
const ENCODED_SEPARATOR = /%(?:2f|5c)/i;
const PERCENT_ESCAPE = /%([0-9A-Fa-f]{2})/g;
const ENCODED_DOT = /%2e/gi;

export function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

export function parseLocaleToken(value: string): string | null {
  return LOCALE_TOKEN_PATTERN.test(value) ? value : null;
}

export function parseHashToken(value: string): string | null {
  return HASH_TOKEN_PATTERN.test(value) ? value : null;
}

function splitTarget(rawTarget: string): { path: string; search: string } {
  let target = rawTarget;
  const absolute = ABSOLUTE_FORM.exec(target);
  if (absolute !== null) {
    target = target.slice(absolute[0].length);
    if (!target.startsWith('/')) target = `/${target}`;
  }
  const fragment = target.indexOf('#');
  if (fragment !== -1) target = target.slice(0, fragment);
  const query = target.indexOf('?');
  return query === -1
    ? { path: target, search: '' }
    : { path: target.slice(0, query), search: target.slice(query) };
}

export function validateRawPathTarget(
  rawTarget: string
):
  | { ok: true; pathname: string; search: string }
  | { ok: false; reason: string } {
  if (hasControlCharacter(rawTarget)) {
    return { ok: false, reason: 'control-character' };
  }
  const { path, search } = splitTarget(rawTarget);
  if (!path.startsWith('/')) return { ok: false, reason: 'not-origin-form' };
  if (path.includes('\\')) return { ok: false, reason: 'backslash' };
  if (path.includes('//')) return { ok: false, reason: 'empty-segment' };
  if (MALFORMED_PERCENT.test(path)) {
    return { ok: false, reason: 'malformed-percent-encoding' };
  }
  if (ENCODED_NUL.test(path)) return { ok: false, reason: 'encoded-nul' };
  if (ENCODED_SEPARATOR.test(path)) {
    return { ok: false, reason: 'encoded-separator' };
  }
  for (const segment of path.split('/')) {
    const decoded = segment.replace(ENCODED_DOT, '.');
    if (decoded === '.' || decoded === '..') {
      return { ok: false, reason: 'dot-segment' };
    }
  }
  return { ok: true, pathname: path, search };
}

/** Path segments as the most lenient static server could resolve them. */
function lenientSegments(rawTarget: string): string[] {
  let path = splitTarget(rawTarget).path;
  for (;;) {
    const decoded = path.replace(PERCENT_ESCAPE, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16))
    );
    if (decoded === path) break;
    path = decoded;
  }
  const segments: string[] = [];
  for (const rawSegment of path.replace(/\\/g, '/').toLowerCase().split('/')) {
    const segment = rawSegment.split('\u0000')[0].split(';')[0];
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      segments.pop();
      continue;
    }
    const trimmed = trimEnd(
      segment,
      (code) => code === 0x2e || isWhitespace(code)
    );
    if (trimmed !== '') segments.push(trimmed);
  }
  return segments;
}

function isLenientlyUnder(rawTarget: string, prefix: string): boolean {
  const prefixSegments = lenientSegments(prefix);
  const segments = lenientSegments(rawTarget);
  return prefixSegments.every((segment, index) => segments[index] === segment);
}

export function isPrivateHeadersPath(
  rawTarget: string,
  headersPrefix: string = DEFAULT_HEADERS_PREFIX
): boolean {
  return isLenientlyUnder(rawTarget, headersPrefix);
}

function isUnder(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function encodePathSegments(pathname: string): string {
  return pathname
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function decodeChunkPath(rawFile: string): string | null {
  if (!rawFile.startsWith('/')) return null;
  const rawSegments = rawFile.slice(1).split('/');
  const decodedSegments: string[] = [];
  for (const rawSegment of rawSegments) {
    if (rawSegment === '') return null;
    let decoded: string;
    try {
      decoded = decodeURIComponent(rawSegment);
    } catch {
      return null;
    }
    if (
      decoded === '' ||
      decoded === '.' ||
      decoded === '..' ||
      decoded.includes('/') ||
      decoded.includes('\\') ||
      decoded.includes('\0') ||
      hasControlCharacter(decoded)
    ) {
      return null;
    }
    decodedSegments.push(decoded);
  }
  return `/${decodedSegments.join('/')}`;
}

function chunkUrl(
  manifest: GTSpliceManifest,
  locale: string,
  hash: string,
  urlFile: string
): string {
  return `${manifest.chunkPrefix}/${locale}/${hash}${urlFile}`;
}

type ChunkHit = {
  chunk: GTChunkEntry;
  headerFile: string;
  manifest: GTSpliceManifest;
  isPrevious: boolean;
};

function findChunk(
  manifests: readonly GTSpliceManifest[],
  file: string,
  locale: string,
  hash: string
): ChunkHit | undefined {
  for (let index = 0; index < manifests.length; index++) {
    const manifest = manifests[index];
    if (!Object.hasOwn(manifest.chunks, file)) continue;
    const chunk = manifest.chunks[file];
    if (!Object.hasOwn(chunk.locales, locale)) continue;
    const entry = chunk.locales[locale];
    if (entry.hash !== hash) continue;
    return {
      chunk,
      headerFile: entry.headerFile,
      manifest,
      isPrevious: index > 0,
    };
  }
  return undefined;
}

const localeHashes = new WeakMap<
  GTSpliceManifest,
  Map<string, string | null>
>();

/**
 * The hash every chunk of `locale` shares in its URL, or undefined when the
 * locale has no chunk or its chunks have different hashes
 * (`hashStrategy: 'chunk'`).
 */
export function getLocaleHash(
  manifest: GTSpliceManifest,
  locale: string
): string | undefined {
  let byLocale = localeHashes.get(manifest);
  if (byLocale === undefined) {
    byLocale = new Map();
    for (const chunk of Object.values(manifest.chunks)) {
      for (const [chunkLocale, entry] of Object.entries(chunk.locales)) {
        const known = byLocale.get(chunkLocale);
        if (known === undefined) byLocale.set(chunkLocale, entry.hash);
        else if (known !== entry.hash) byLocale.set(chunkLocale, null);
      }
    }
    localeHashes.set(manifest, byLocale);
  }
  return byLocale.get(locale) ?? undefined;
}

function findPassthrough(
  manifests: readonly GTSpliceManifest[],
  file: string,
  locale: string,
  hash: string
): { manifest: GTSpliceManifest; isPrevious: boolean } | undefined {
  for (let index = 0; index < manifests.length; index++) {
    const manifest = manifests[index];
    if (
      manifest.passthroughChunks.includes(file) &&
      getLocaleHash(manifest, locale) === hash
    ) {
      return { manifest, isPrevious: index > 0 };
    }
  }
  return undefined;
}

export function matchChunkRequest(
  manifest: GTSpliceManifest,
  rawPathname: string,
  previousManifests: readonly GTSpliceManifest[] = []
): MatchChunkResult {
  const target = validateRawPathTarget(rawPathname);
  if (!target.ok) {
    return isLenientlyUnder(rawPathname, manifest.chunkPrefix)
      ? { kind: 'invalid', status: 400, reason: target.reason }
      : { kind: 'pass' };
  }
  const { pathname } = target;
  if (!isUnder(pathname, manifest.chunkPrefix)) return { kind: 'pass' };
  const liveSwitch = manifest.liveSwitch;
  if (
    liveSwitch !== null &&
    (isUnder(pathname, liveSwitch.slotsPrefix) ||
      pathname === liveSwitch.switchPath)
  ) {
    return { kind: 'pass' };
  }

  const rest = pathname.slice(manifest.chunkPrefix.length + 1);
  const localeEnd = rest.indexOf('/');
  const hashEnd = localeEnd === -1 ? -1 : rest.indexOf('/', localeEnd + 1);
  if (localeEnd === -1 || hashEnd === -1 || hashEnd === rest.length - 1) {
    return { kind: 'invalid', status: 404, reason: 'unknown-chunk' };
  }
  const locale = parseLocaleToken(rest.slice(0, localeEnd));
  if (locale === null) {
    return { kind: 'invalid', status: 400, reason: 'invalid-locale' };
  }
  const hash = parseHashToken(rest.slice(localeEnd + 1, hashEnd));
  if (hash === null) {
    return { kind: 'invalid', status: 400, reason: 'invalid-hash' };
  }
  const rawFile = rest.slice(hashEnd);
  const decodedFile = decodeChunkPath(rawFile);
  if (decodedFile === null) {
    return {
      kind: 'invalid',
      status: 400,
      reason: 'malformed-percent-encoding',
    };
  }
  const candidates: Array<{ file: string; urlFile: string }> = [
    { file: decodedFile, urlFile: encodePathSegments(decodedFile) },
  ];
  if (rawFile !== decodedFile) {
    candidates.push({ file: rawFile, urlFile: rawFile });
  }
  const manifests = [manifest, ...previousManifests];

  for (const candidate of candidates) {
    const hit = findChunk(manifests, candidate.file, locale, hash);
    if (hit !== undefined) {
      return {
        kind: 'chunk',
        locale,
        hash,
        file: candidate.file,
        headerFile: hit.headerFile,
        chunk: hit.chunk,
        manifest: hit.manifest,
        isPrevious: hit.isPrevious,
      };
    }
  }

  for (const candidate of candidates) {
    const passthrough = findPassthrough(
      manifests,
      candidate.file,
      locale,
      hash
    );
    if (passthrough !== undefined) {
      return {
        kind: 'passthrough',
        locale,
        hash,
        file: candidate.file,
        ...passthrough,
      };
    }
  }

  for (const candidate of candidates) {
    const sourceFile = candidate.file.endsWith('.map')
      ? candidate.file.slice(0, -4)
      : undefined;
    if (
      sourceFile !== undefined &&
      (findChunk(manifests, sourceFile, locale, hash) !== undefined ||
        findPassthrough(manifests, sourceFile, locale, hash) !== undefined)
    ) {
      return {
        kind: 'sourcemap',
        locale,
        hash,
        englishMapPath: candidate.urlFile,
      };
    }
  }

  for (const candidate of candidates) {
    const sourceFile = candidate.file.endsWith('.map')
      ? candidate.file.slice(0, -4)
      : undefined;
    const currentFile = sourceFile ?? candidate.file;
    let currentHash: string | undefined;
    if (
      Object.hasOwn(manifest.chunks, currentFile) &&
      Object.hasOwn(manifest.chunks[currentFile].locales, locale)
    ) {
      currentHash = manifest.chunks[currentFile].locales[locale].hash;
    } else if (manifest.passthroughChunks.includes(currentFile)) {
      currentHash = getLocaleHash(manifest, locale);
    }
    if (currentHash !== undefined) {
      return {
        kind: 'stale-hash',
        locale,
        requestedHash: hash,
        currentHash,
        file: candidate.file,
        canonicalUrl: chunkUrl(
          manifest,
          locale,
          currentHash,
          candidate.urlFile
        ),
      };
    }
  }
  return { kind: 'invalid', status: 404, reason: 'unknown-chunk' };
}

type SlotEntry = {
  id: string;
  headerFile: string;
  slots: number;
  manifest: GTSpliceManifest;
  isPrevious: boolean;
};

const slotIndexes = new WeakMap<
  GTSpliceManifest,
  Map<string, readonly GTChunkEntry[]>
>();

function slotIndex(
  manifest: GTSpliceManifest
): Map<string, readonly GTChunkEntry[]> {
  const cached = slotIndexes.get(manifest);
  if (cached !== undefined) return cached;
  const index = new Map<string, GTChunkEntry[]>();
  for (const chunk of Object.values(manifest.chunks)) {
    if (chunk.id === undefined) continue;
    const entries = index.get(chunk.id);
    if (entries === undefined) index.set(chunk.id, [chunk]);
    else entries.push(chunk);
  }
  slotIndexes.set(manifest, index);
  return index;
}

function findSlot(
  manifests: readonly GTSpliceManifest[],
  id: string,
  locale: string
): SlotEntry | undefined {
  for (let index = 0; index < manifests.length; index++) {
    const manifest = manifests[index];
    const chunks = slotIndex(manifest).get(id);
    if (chunks === undefined) continue;
    for (const chunk of chunks) {
      if (!Object.hasOwn(chunk.locales, locale)) continue;
      return {
        id,
        headerFile: chunk.locales[locale].headerFile,
        slots: chunk.slots ?? 0,
        manifest,
        isPrevious: index > 0,
      };
    }
  }
  return undefined;
}

function knowsLocale(
  manifests: readonly GTSpliceManifest[],
  locale: string
): boolean {
  return manifests.some(
    (manifest) =>
      manifest.defaultLocale === locale || manifest.locales.includes(locale)
  );
}

export function matchSlotsRequest(
  manifest: GTSpliceManifest,
  rawUrl: string,
  previousManifests: readonly GTSpliceManifest[] = []
): MatchSlotsResult {
  const liveSwitch = manifest.liveSwitch;
  if (liveSwitch === null) return { kind: 'pass' };

  const target = validateRawPathTarget(rawUrl);
  if (!target.ok) {
    return isLenientlyUnder(rawUrl, liveSwitch.slotsPrefix) ||
      isLenientlyUnder(rawUrl, liveSwitch.switchPath)
      ? { kind: 'invalid', status: 400, reason: target.reason }
      : { kind: 'pass' };
  }
  const { pathname, search } = target;
  const manifests = [manifest, ...previousManifests];

  if (pathname === liveSwitch.switchPath) {
    const params = new URLSearchParams(search);
    const locale = parseLocaleToken(params.get('locale') ?? '');
    if (locale === null) {
      return {
        kind: 'invalid',
        status: 400,
        reason: 'invalid-locale',
        errorCode: 'invalid-locale',
      };
    }
    if (!knowsLocale(manifests, locale)) {
      return {
        kind: 'invalid',
        status: 404,
        reason: 'unknown-locale',
        errorCode: 'unknown-locale',
      };
    }
    const requested = (params.get('chunks') ?? '').split(',');
    if (requested.length > liveSwitch.maxBatch) {
      return {
        kind: 'invalid',
        status: 400,
        reason: 'too-many-chunks',
        errorCode: 'too-many-chunks',
      };
    }
    const ids: string[] = [];
    const seen = new Set<string>();
    for (const value of requested) {
      const id = parseHashToken(value);
      if (id === null) {
        return {
          kind: 'invalid',
          status: 400,
          reason: 'invalid-chunk-id',
          errorCode: 'invalid-chunk-id',
        };
      }
      if (seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
    ids.sort();
    const entries: Array<{
      id: string;
      headerFile: string;
      slots: number;
      isPrevious: boolean;
    }> = [];
    for (const id of ids) {
      const slot = findSlot(manifests, id, locale);
      if (slot === undefined) {
        return {
          kind: 'invalid',
          status: 404,
          reason: `unknown-chunk: ${id}`,
          errorCode: 'unknown-chunk',
        };
      }
      entries.push({
        id,
        headerFile: slot.headerFile,
        slots: slot.slots,
        isPrevious: slot.isPrevious,
      });
    }
    return { kind: 'batch', locale, ids, entries, manifest };
  }

  if (!isUnder(pathname, liveSwitch.slotsPrefix)) return { kind: 'pass' };

  const rest = pathname.slice(liveSwitch.slotsPrefix.length + 1);
  const separator = rest.indexOf('/');
  if (
    separator === -1 ||
    rest.indexOf('/', separator + 1) !== -1 ||
    !rest.endsWith('.json')
  ) {
    return {
      kind: 'invalid',
      status: 404,
      reason: 'unknown-chunk',
      errorCode: 'unknown-chunk',
    };
  }
  const locale = parseLocaleToken(rest.slice(0, separator));
  if (locale === null) {
    return {
      kind: 'invalid',
      status: 400,
      reason: 'invalid-locale',
      errorCode: 'invalid-locale',
    };
  }
  const id = parseHashToken(rest.slice(separator + 1, -'.json'.length));
  if (id === null) {
    return {
      kind: 'invalid',
      status: 400,
      reason: 'invalid-chunk-id',
      errorCode: 'invalid-chunk-id',
    };
  }
  const slot = findSlot(manifests, id, locale);
  if (slot === undefined) {
    return {
      kind: 'invalid',
      status: 404,
      reason: 'unknown-chunk',
      errorCode: 'unknown-chunk',
    };
  }
  return {
    kind: 'slot',
    locale,
    id,
    headerFile: slot.headerFile,
    slots: slot.slots,
    manifest: slot.manifest,
    isPrevious: slot.isPrevious,
  };
}
