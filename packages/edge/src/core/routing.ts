import { HASH_TOKEN_PATTERN, LOCALE_TOKEN_PATTERN } from './constants.js';
import type {
  ChunkRouteMatch,
  GTChunkEntry,
  GTSpliceManifest,
  SwitchRouteMatch,
} from './types.js';

const ABS_FORM = /^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/?#]*/;
const NESTED_DESTS = new Set(['iframe', 'frame', 'embed', 'object']);
const chunkIdIndexes = new WeakMap<
  GTSpliceManifest,
  Map<string, { file: string; chunk: GTChunkEntry }>
>();

export function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return true;
  }
  return false;
}

export const encodePathSegments = (pathname: string): string =>
  pathname.split('/').map(encodeURIComponent).join('/');

function extractPath(rawTarget: string): string {
  let t = rawTarget;
  const abs = ABS_FORM.exec(t);
  if (abs) {
    t = t.slice(abs[0].length);
    if (!t.startsWith('/')) t = `/${t}`;
  }
  const cut = t.search(/[?#]/);
  return cut === -1 ? t : t.slice(0, cut);
}

export function validateRawPathTarget(
  rawTarget: string
): { ok: true; pathname: string } | { ok: false; reason: string } {
  if (hasControlCharacter(rawTarget))
    return { ok: false, reason: 'control-character' };
  const p = extractPath(rawTarget);
  if (!p.startsWith('/')) return { ok: false, reason: 'not-origin-form' };
  if (p.includes('\\')) return { ok: false, reason: 'backslash' };
  if (p.includes('//')) return { ok: false, reason: 'empty-segment' };
  if (/%(?![0-9A-Fa-f]{2})/.test(p))
    return { ok: false, reason: 'malformed-percent-encoding' };
  if (/%00/.test(p)) return { ok: false, reason: 'encoded-nul' };
  if (/%(?:2f|5c)/i.test(p)) return { ok: false, reason: 'encoded-separator' };
  for (const seg of p.split('/')) {
    const d = seg.replace(/%2e/gi, '.');
    if (d === '.' || d === '..') return { ok: false, reason: 'dot-segment' };
  }
  return { ok: true, pathname: p };
}

/** Path segments as the most lenient static server could resolve them. */
function lenientSegments(rawTarget: string): string[] {
  let p = extractPath(rawTarget);
  for (let pass = 0; pass < 16; pass++) {
    const d = p.replace(/%([0-9A-Fa-f]{2})/g, (_, h: string) =>
      String.fromCharCode(Number.parseInt(h, 16))
    );
    if (d === p) break;
    p = d;
  }
  const segs: string[] = [];
  for (const raw of p.replace(/\\/g, '/').toLowerCase().split('/')) {
    const seg = raw.split('\u0000')[0].split(';')[0];
    if (!seg || seg === '.') continue;
    if (seg === '..') segs.pop();
    else {
      let end = seg.length;
      while (end > 0) {
        const ch = seg.charCodeAt(end - 1);
        if (ch === 46 || ch === 32 || ch === 9) end--;
        else break;
      }
      if (end > 0) segs.push(end === seg.length ? seg : seg.slice(0, end));
    }
  }
  return segs;
}

export function isUnderPrefix(rawTarget: string, prefix: string): boolean {
  const pre = lenientSegments(prefix);
  if (pre.length === 0) return false;
  const segs = lenientSegments(rawTarget);
  return pre.every((seg, i) => segs[i] === seg);
}

const isExact = (p: string, pre: string) =>
  p === pre || p.startsWith(`${pre}/`);

function decodeChunkPath(rawFile: string): string | null {
  if (!rawFile.startsWith('/')) return null;
  const out: string[] = [];
  for (const seg of rawFile.slice(1).split('/')) {
    if (!seg) return null;
    let d: string;
    try {
      d = decodeURIComponent(seg);
    } catch {
      return null;
    }
    if (
      !d ||
      d === '.' ||
      d === '..' ||
      /[\\/]/.test(d) ||
      hasControlCharacter(d)
    ) {
      return null;
    }
    out.push(d);
  }
  return `/${out.join('/')}`;
}

export function matchChunkRequest(
  manifest: GTSpliceManifest,
  rawPathname: string
): ChunkRouteMatch {
  const target = validateRawPathTarget(rawPathname);
  if (!target.ok) {
    return isUnderPrefix(rawPathname, manifest.chunkPrefix)
      ? { kind: 'invalid', status: 400, reason: target.reason }
      : { kind: 'pass' };
  }
  const { pathname } = target;
  if (
    !isExact(pathname, manifest.chunkPrefix) ||
    isExact(pathname, manifest.headersPrefix) ||
    pathname === manifest.liveSwitch.switchPath
  ) {
    return { kind: 'pass' };
  }

  const rest = pathname.slice(manifest.chunkPrefix.length + 1);
  const locEnd = rest.indexOf('/');
  const hashEnd = locEnd === -1 ? -1 : rest.indexOf('/', locEnd + 1);
  if (locEnd === -1 || hashEnd === -1 || hashEnd === rest.length - 1) {
    return { kind: 'invalid', status: 404, reason: 'unknown-chunk' };
  }
  const locale = rest.slice(0, locEnd);
  if (!LOCALE_TOKEN_PATTERN.test(locale))
    return { kind: 'invalid', status: 400, reason: 'invalid-locale' };
  const hash = rest.slice(locEnd + 1, hashEnd);
  if (!HASH_TOKEN_PATTERN.test(hash))
    return { kind: 'invalid', status: 400, reason: 'invalid-hash' };
  const rawFile = rest.slice(hashEnd);
  const decoded = decodeChunkPath(rawFile);
  if (!decoded)
    return {
      kind: 'invalid',
      status: 400,
      reason: 'malformed-percent-encoding',
    };

  const candidates = [
    { file: decoded, urlFile: encodePathSegments(decoded) },
    ...(rawFile !== decoded ? [{ file: rawFile, urlFile: rawFile }] : []),
  ];
  let matchedChunk = false;
  for (const c of candidates) {
    if (!Object.hasOwn(manifest.chunks, c.file)) continue;
    matchedChunk = true;
    const chunk = manifest.chunks[c.file];
    if (!Object.hasOwn(chunk.locales, locale)) continue;
    const entry = chunk.locales[locale];
    if (entry.hash === hash) {
      return {
        kind: 'chunk',
        locale,
        hash,
        file: c.file,
        urlFile: c.urlFile,
        chunk,
        entry,
      };
    }
    return {
      kind: 'stale-hash',
      locale,
      requestedHash: hash,
      currentHash: entry.hash,
      file: c.file,
      canonicalUrl: `${manifest.chunkPrefix}/${locale}/${entry.hash}${c.urlFile}`,
    };
  }
  const lowerDecoded = decoded.toLowerCase();
  const isKnownChunkCaseInsensitive =
    matchedChunk ||
    Object.keys(manifest.chunks).some(
      (key) => key.toLowerCase() === lowerDecoded
    );
  if (
    !isKnownChunkCaseInsensitive &&
    manifest.locales.includes(locale) &&
    !isUnderPrefix(decoded, manifest.headersPrefix) &&
    !isUnderPrefix(rawFile, manifest.headersPrefix) &&
    !isUnderPrefix(decoded, manifest.chunkPrefix) &&
    !isUnderPrefix(rawFile, manifest.chunkPrefix) &&
    decoded !== manifest.liveSwitch.switchPath
  ) {
    return {
      kind: 'asset',
      locale,
      hash,
      file: decoded,
      urlFile: encodePathSegments(decoded),
    };
  }
  return { kind: 'invalid', status: 404, reason: 'unknown-chunk' };
}

export function matchSwitchRequest(
  manifest: GTSpliceManifest,
  url: URL
): SwitchRouteMatch {
  if (url.pathname !== manifest.liveSwitch.switchPath) return { kind: 'pass' };
  const locale = url.searchParams.get('locale')?.trim() ?? '';
  if (!locale || !manifest.locales.includes(locale)) {
    return { kind: 'invalid', status: 400, reason: 'invalid-locale' };
  }
  const rawChunks = url.searchParams.get('chunks');
  if (!rawChunks)
    return { kind: 'invalid', status: 400, reason: 'missing-chunks' };

  let index = chunkIdIndexes.get(manifest);
  if (!index) {
    index = new Map(
      Object.entries(manifest.chunks).map(([file, chunk]) => [
        chunk.id,
        { file, chunk },
      ])
    );
    chunkIdIndexes.set(manifest, index);
  }
  const seen = new Set<string>();
  const resolved: Array<{ file: string; chunk: GTChunkEntry }> = [];
  for (const part of rawChunks.split(',')) {
    const id = part.trim();
    if (!id) return { kind: 'invalid', status: 400, reason: 'empty-chunk-id' };
    if (seen.has(id)) continue;
    seen.add(id);
    if (seen.size > manifest.liveSwitch.maxBatch) {
      return { kind: 'invalid', status: 400, reason: 'batch-too-large' };
    }
    const hit = index.get(id);
    if (!hit)
      return { kind: 'invalid', status: 404, reason: 'unknown-chunk-id' };
    resolved.push(hit);
  }
  return { kind: 'switch', locale, chunks: resolved };
}

export function isDocumentNavigation(
  request: Request,
  pathname: string
): boolean {
  const last = pathname.slice(pathname.lastIndexOf('/') + 1);
  if (last && !last.toLowerCase().endsWith('.html') && last.includes('.'))
    return false;
  const dest = request.headers.get('sec-fetch-dest')?.toLowerCase();
  const mode = request.headers.get('sec-fetch-mode')?.toLowerCase();
  const accept = request.headers.get('accept')?.toLowerCase();
  if (dest !== undefined) {
    return (
      dest === 'document' ||
      (NESTED_DESTS.has(dest) &&
        mode === 'navigate' &&
        Boolean(accept?.includes('text/html')))
    );
  }
  if (mode === 'navigate') return true;
  if (accept !== undefined) return accept.includes('text/html');
  return (
    pathname === '/' ||
    pathname.endsWith('/') ||
    last.toLowerCase().endsWith('.html')
  );
}
