import {
  DEFAULT_CHUNK_PREFIX,
  DEFAULT_COOKIE_NAME,
  DEFAULT_HEADER_DECLARATION,
  DEFAULT_HEADERS_PREFIX,
  DEFAULT_LIVE_SWITCH_CALLEE,
  DEFAULT_LIVE_SWITCH_MAX_BATCH,
  DEFAULT_SWITCH_PATH,
  HASH_TOKEN_PATTERN,
  LOCALE_TOKEN_PATTERN,
} from '../core/constants.js';
import { hasControlCharacter, isUnderPrefix } from '../core/routing.js';
import type {
  AssetStore,
  GTChunkEntry,
  GTChunkLocaleEntry,
  GTSpliceManifest,
  GTSpliceManifestInput,
} from '../core/types.js';

const HTTP_TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const JS_IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const DECL_RE = /^(?:const|let|var)\s+[A-Za-z_$][A-Za-z0-9_$]*\s*=$/;
const CHUNK_ID = /^[A-Za-z0-9._-]{1,128}$/;
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const RESERVED = new Set(
  'await break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with yield'.split(
    ' '
  )
);
const decoder = new TextDecoder();
const isRec = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const fail = (msg: string): never => {
  throw new Error(msg);
};

function safePath(value: unknown, field: string): string {
  if (
    typeof value !== 'string' ||
    !value.startsWith('/') ||
    value === '/' ||
    value.endsWith('/') ||
    hasControlCharacter(value) ||
    /[\\?#]/.test(value) ||
    value.includes('//')
  ) {
    fail(`Invalid manifest ${field}.`);
  }
  for (const seg of (value as string).split('/')) {
    const d = seg.replace(/%2e/gi, '.');
    if (d === '.' || d === '..') fail(`Traversal in ${field}.`);
  }
  return value as string;
}

function httpToken(value: unknown, field: string): string {
  if (typeof value !== 'string' || !HTTP_TOKEN.test(value)) {
    fail(`Invalid manifest ${field}.`);
  }
  return value as string;
}

function parseChunks(
  raw: unknown,
  locales: ReadonlySet<string>
): Record<string, GTChunkEntry> {
  if (!isRec(raw)) fail('Invalid manifest chunks.');
  const chunks: Record<string, GTChunkEntry> = Object.create(null);
  const seenIds = new Set<string>();
  for (const [file, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (BAD_KEYS.has(file)) fail(`Invalid chunk key "${file}".`);
    safePath(file, `chunks["${file}"]`);
    if (!isRec(entry)) fail(`Invalid chunk "${file}".`);
    const { id, slots, locales: rawLocs } = entry as Record<string, unknown>;
    if (typeof id !== 'string' || !CHUNK_ID.test(id))
      fail(`Invalid chunk id "${file}".`);
    if (seenIds.has(id as string)) fail(`Duplicate chunk id "${id}".`);
    seenIds.add(id as string);
    if (typeof slots !== 'number' || !Number.isInteger(slots) || slots < 0) {
      fail(`Invalid slots "${file}".`);
    }
    if (!isRec(rawLocs)) fail(`Invalid locales "${file}".`);
    const locs: Record<string, GTChunkLocaleEntry> = Object.create(null);
    for (const [loc, item] of Object.entries(
      rawLocs as Record<string, unknown>
    )) {
      if (BAD_KEYS.has(loc) || !locales.has(loc) || !isRec(item)) {
        fail(`Invalid locale "${loc}" in "${file}".`);
      }
      const { hash, headerFile } = item as Record<string, unknown>;
      if (typeof hash !== 'string' || !HASH_TOKEN_PATTERN.test(hash)) {
        fail(`Invalid hash "${file}" (${loc}).`);
      }
      locs[loc] = {
        hash: hash as string,
        headerFile: safePath(headerFile, 'headerFile'),
      };
    }
    chunks[file] = { id: id as string, slots: slots as number, locales: locs };
  }
  return chunks;
}

export function defineManifest(input: GTSpliceManifestInput): GTSpliceManifest {
  if (!isRec(input)) fail('Invalid manifest.');
  if (input.version !== undefined && input.version !== 1)
    fail('Invalid manifest version.');
  const { defaultLocale } = input;
  if (
    typeof defaultLocale !== 'string' ||
    !LOCALE_TOKEN_PATTERN.test(defaultLocale)
  ) {
    fail('Invalid manifest defaultLocale.');
  }
  if (!Array.isArray(input.locales) || input.locales.length === 0) {
    fail('Invalid manifest locales.');
  }
  const locales: string[] = [];
  const localeSet = new Set<string>();
  for (const loc of input.locales) {
    if (typeof loc !== 'string' || !LOCALE_TOKEN_PATTERN.test(loc)) {
      fail(`Invalid manifest locale "${String(loc)}".`);
    }
    if (!localeSet.has(loc)) {
      localeSet.add(loc);
      locales.push(loc);
    }
  }
  if (!localeSet.has(defaultLocale))
    fail('manifest.locales must include defaultLocale.');

  const chunkPrefix = safePath(
    input.chunkPrefix ?? DEFAULT_CHUNK_PREFIX,
    'chunkPrefix'
  );
  const headersPrefix = safePath(
    input.headersPrefix ?? DEFAULT_HEADERS_PREFIX,
    'headersPrefix'
  );
  if (isUnderPrefix(chunkPrefix, headersPrefix)) {
    fail('chunkPrefix overlaps headersPrefix.');
  }

  const headerDeclaration =
    input.headerDeclaration ?? DEFAULT_HEADER_DECLARATION;
  if (
    typeof headerDeclaration !== 'string' ||
    !DECL_RE.test(headerDeclaration.trim()) ||
    /[\r\n]/.test(headerDeclaration)
  ) {
    fail('Invalid manifest headerDeclaration.');
  }

  const cookieName = httpToken(
    input.cookieName ?? DEFAULT_COOKIE_NAME,
    'cookieName'
  );
  const enableI18nCookieName =
    input.enableI18nCookieName == null
      ? null
      : httpToken(input.enableI18nCookieName, 'enableI18nCookieName');

  const ls = input.liveSwitch ?? {};
  if (!isRec(ls)) fail('Invalid manifest liveSwitch.');
  const callee = ls.callee ?? DEFAULT_LIVE_SWITCH_CALLEE;
  if (
    typeof callee !== 'string' ||
    !JS_IDENT.test(callee) ||
    RESERVED.has(callee)
  ) {
    fail('Invalid manifest liveSwitch.callee.');
  }
  const switchPath = safePath(
    ls.switchPath ?? DEFAULT_SWITCH_PATH,
    'switchPath'
  );
  if (
    switchPath === chunkPrefix ||
    isUnderPrefix(switchPath, headersPrefix) ||
    isUnderPrefix(headersPrefix, switchPath)
  ) {
    fail('switchPath collision.');
  }
  const maxBatch = ls.maxBatch ?? DEFAULT_LIVE_SWITCH_MAX_BATCH;
  if (
    typeof maxBatch !== 'number' ||
    !Number.isInteger(maxBatch) ||
    maxBatch < 1 ||
    maxBatch > 1024
  ) {
    fail('Invalid manifest liveSwitch.maxBatch.');
  }

  const documents: Record<string, string> = Object.create(null);
  if (input.documents !== undefined) {
    if (!isRec(input.documents)) fail('Invalid manifest documents.');
    for (const [loc, doc] of Object.entries(input.documents)) {
      if (BAD_KEYS.has(loc) || !localeSet.has(loc))
        fail(`Invalid document locale "${loc}".`);
      documents[loc] = safePath(doc, `documents["${loc}"]`);
    }
  }

  const chunks = parseChunks(input.chunks, localeSet);
  const headerFiles = new Set<string>();
  for (const chunk of Object.values(chunks)) {
    for (const entry of Object.values(chunk.locales)) {
      headerFiles.add(entry.headerFile.toLowerCase());
    }
  }
  const publicAssets: string[] = [];
  if (input.publicAssets !== undefined) {
    if (!Array.isArray(input.publicAssets)) {
      fail('Invalid manifest publicAssets.');
    }
    const seenAssets = new Set<string>();
    for (const rawAsset of input.publicAssets) {
      const asset = safePath(rawAsset, 'publicAssets');
      if (
        isUnderPrefix(asset, headersPrefix) ||
        isUnderPrefix(asset, chunkPrefix) ||
        asset === switchPath ||
        headerFiles.has(asset.toLowerCase())
      ) {
        fail(`Public asset "${asset}" overlaps protected route.`);
      }
      if (!seenAssets.has(asset)) {
        seenAssets.add(asset);
        publicAssets.push(asset);
      }
    }
  }

  return {
    version: 1,
    defaultLocale,
    locales,
    chunkPrefix,
    headersPrefix,
    headerDeclaration,
    cookieName,
    enableI18nCookieName,
    liveSwitch: { callee, switchPath, maxBatch },
    documents,
    chunks,
    publicAssets,
  };
}

export async function manifestFromStore(
  store: AssetStore,
  path: string = `${DEFAULT_HEADERS_PREFIX}/manifest.json`
): Promise<GTSpliceManifest> {
  const asset = await store.get(path);
  if (!asset) fail(`Manifest not found at "${path}".`);
  const raw =
    typeof asset!.body === 'string'
      ? asset!.body
      : asset!.body instanceof Uint8Array
        ? decoder.decode(asset!.body)
        : await new Response(asset!.body).text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    fail(`Manifest at "${path}" is not valid JSON.`);
  }
  return defineManifest(parsed as GTSpliceManifestInput);
}
