import { createHash } from 'node:crypto';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import type {
  GTChunkEntry,
  GTSpliceManifest,
  GTSpliceManifestInput,
  HeaderLocation,
} from 'gt-edge' with { 'resolution-mode': 'import' };
import type { MaterializeStaticResult } from 'gt-edge/static' with {
  'resolution-mode': 'import',
};
import {
  moveChunkMap,
  type BundledChunk,
} from '../chunk-translations/chunkSourceMap';
import { loadTranslationFiles } from '../chunk-translations/loadTranslationFiles';
import { convertEnglishPluralFallback } from './pluralFallback';
import type { SpliceTranslationsState } from './resolveSpliceConfig';
import {
  compareStrings,
  formatSpliceHeader,
  stringifySlots,
} from './rewriteSpliceChunk';

/** The part of a Rollup plugin context the build emits its files with. */
export type SpliceEmitContext = {
  emitFile(file: { type: 'asset'; fileName: string; source: string }): unknown;
};

type SpliceChunk = BundledChunk & {
  type: 'chunk';
  code: string;
  preliminaryFileName?: string;
  imports?: readonly string[];
  dynamicImports?: readonly string[];
};

type SpliceAsset = {
  type: 'asset';
  fileName: string;
  source: string | Uint8Array;
};

export type SpliceBundle = Record<string, { type: string; source?: unknown }>;

export type SpliceBundleResult = {
  manifest: GTSpliceManifest;
  /** Target locales without a translations file, which render the default locale */
  missingLocales: string[];
};

const CONTENT_HASH_LENGTH = 12;
const JS_FILE = /\.[cm]?js$/;

const createLostHeaderError = (file: string) =>
  createDiagnosticMessage({
    source: '@generaltranslation/compiler',
    severity: 'Error',
    whatHappened: `The chunk ${file} lost the header of its spliced translations`,
    why: 'a plugin that ran after the General Translation plugin rewrote the start of the chunk',
    fix: 'Do not rewrite chunks that hold spliced translations after the bundle is generated',
  });

/**
 * Writes the header of each chunk with spliced translations, and emits what
 * gt-edge serves the chunks in each locale with: the header of each chunk
 * in each target locale, each locale's document, and the manifest. Runs once
 * the chunks are minified and named, as the last `generateBundle` hook.
 *
 * Every list is sorted, so the same input builds the same files.
 */
export async function emitSpliceBundle(
  context: SpliceEmitContext,
  bundle: SpliceBundle,
  state: SpliceTranslationsState,
  { base }: { base: string }
): Promise<SpliceBundleResult> {
  const chunks = Object.values(bundle).filter(isChunk);
  const translated = new Map<string, readonly string[]>();
  for (const chunk of chunks) {
    const rendered = chunk.preliminaryFileName ?? chunk.fileName;
    const slotHashes =
      state.chunkSlots.get(rendered) ?? state.chunkSlots.get(chunk.fileName);
    if (!slotHashes) continue;
    if (rendered !== chunk.fileName) {
      state.chunkSlots.delete(rendered);
      state.chunkSlots.set(chunk.fileName, slotHashes);
    }
    translated.set(chunk.fileName, slotHashes);
    writeHeader(bundle, chunk, formatSpliceHeader(state, slotHashes));
  }
  const files = [...translated.keys()].sort(compareStrings);
  const headerLocation = findHeaderLocation(
    files.map((file) => bundle[file] as SpliceChunk),
    state.headerDeclaration
  );

  const table = loadTranslationFiles(state.output, state.targetLocales);
  const missingLocales = state.targetLocales.filter((locale) => !table[locale]);
  const headersDir = stripLeadingSlash(state.headersPrefix);
  const emitted = new Set<string>();
  const chunkEntries: Record<string, GTChunkEntry> = {};
  for (const file of files) chunkEntries[`/${file}`] = { locales: {} };
  // The hash in the URL of each translated chunk, by locale
  const urlHashes = new Map<string, Map<string, string>>();
  for (const locale of state.targetLocales) {
    const translations = table[locale] ?? {};
    const headers = files.map((file) => {
      const slots = translated.get(file)!.map((hash) => {
        const translation = translations[hash];
        if (translation !== undefined) return translation;
        const slot = state.slots.get(hash);
        return slot?.kind === 'tree'
          ? convertEnglishPluralFallback(slot.defaultValue)
          : null;
      });
      const json = stringifySlots(slots);
      return { file, json, hash: hashContent(json) };
    });
    const localeHash =
      state.hashStrategy === 'locale'
        ? hashContent(
            headers.map(({ file, json }) => `/${file}\n${json}`).join('\n')
          )
        : undefined;
    const hashes = new Map<string, string>();
    for (const { file, json, hash } of headers) {
      const headerFile = `${headersDir}/${locale}/${hash}.json`;
      if (!emitted.has(headerFile)) {
        emitted.add(headerFile);
        context.emitFile({ type: 'asset', fileName: headerFile, source: json });
      }
      const urlHash = localeHash ?? hash;
      hashes.set(file, urlHash);
      chunkEntries[`/${file}`].locales[locale] = {
        hash: urlHash,
        headerFile: `/${headerFile}`,
      };
    }
    urlHashes.set(locale, hashes);
  }

  const documents: Record<string, string> = {};
  const html = state.documents === 'spa' ? findDocument(bundle) : undefined;
  if (html) {
    const source =
      typeof html.source === 'string'
        ? html.source
        : new TextDecoder().decode(html.source);
    documents[state.defaultLocale] = `/${html.fileName}`;
    for (const locale of state.targetLocales) {
      const localizedUrls = new Map(
        [...urlHashes.get(locale)!].map(([file, hash]) => [
          file,
          `${state.chunkPrefix}/${locale}/${hash}/${file}`,
        ])
      );
      const localized = localizeDocument(source, {
        base,
        localizedUrls,
        imports: createImportMap(chunks, localizedUrls, {
          chunkPrefix: state.chunkPrefix,
          locale,
          urlHashes: urlHashes.get(locale)!,
          mapsEveryChunk: state.hashStrategy === 'chunk',
        }),
      });
      const fileName = `${headersDir}/${locale}/${html.fileName}`;
      context.emitFile({ type: 'asset', fileName, source: localized });
      documents[locale] = `/${fileName}`;
    }
  }

  const { defineManifest } = await import('gt-edge');
  const input: GTSpliceManifestInput = {
    version: 1,
    defaultLocale: state.defaultLocale,
    locales: [state.defaultLocale, ...state.targetLocales],
    chunkPrefix: state.chunkPrefix,
    headersPrefix: state.headersPrefix,
    headerDeclaration: state.headerDeclaration,
    headerLocation,
    routing: state.routing,
    cookieName: state.cookieName,
    localeHeader: state.localeHeader,
    chunks: chunkEntries,
    documents,
    liveSwitch: null,
    buildId: null,
  };
  const manifest = defineManifest(input);
  context.emitFile({
    type: 'asset',
    fileName: `${headersDir}/manifest.json`,
    source: `${JSON.stringify(manifest, null, 2)}\n`,
  });
  return { manifest, missingLocales };
}

/**
 * Checks the files the build wrote against its manifest, and with
 * `emit: 'static'` writes each locale's chunks and documents. Runs once the
 * bundle is written.
 */
export async function finalizeSpliceBuild(
  outDir: string,
  state: SpliceTranslationsState
): Promise<MaterializeStaticResult | undefined> {
  const { verifyBuildOutput, materializeStatic } =
    await import('gt-edge/static');
  const manifestPath = `${state.headersPrefix}/manifest.json`;
  await verifyBuildOutput({
    distDir: outDir,
    manifestPath,
    throwOnError: true,
  });
  if (state.emit !== 'static') return undefined;
  return materializeStatic({ distDir: outDir, manifestPath });
}

/** Writes `header` before a chunk's code, and moves its source map down a line. */
function writeHeader(bundle: SpliceBundle, chunk: SpliceChunk, header: string) {
  if (chunk.code.startsWith(header)) return;
  const code = chunk.code;
  chunk.code = header + code;
  moveChunkMap(bundle, chunk, code, [{ start: 0, end: 0, content: header }]);
}

function findHeaderLocation(
  chunks: readonly SpliceChunk[],
  declaration: string
): HeaderLocation {
  let location: HeaderLocation = 'first-line';
  for (const chunk of chunks) {
    if (chunk.code.startsWith(declaration)) continue;
    if (!chunk.code.includes(`\n${declaration}`)) {
      throw new Error(createLostHeaderError(chunk.fileName));
    }
    location = 'line-start';
  }
  return location;
}

/**
 * The import map of a locale's document: each specifier a chunk resolves
 * that does not name the copy of the chunk the locale loads. A localized
 * chunk resolves a relative import under its own URL, where an untranslated
 * chunk is not served and a translated one may have another hash; an
 * untranslated chunk resolves a translated one to the default locale's.
 * With `mapsEveryChunk`, every translated chunk's own path is mapped too.
 */
function createImportMap(
  chunks: readonly SpliceChunk[],
  localizedUrls: ReadonlyMap<string, string>,
  {
    chunkPrefix,
    locale,
    urlHashes,
    mapsEveryChunk,
  }: {
    chunkPrefix: string;
    locale: string;
    urlHashes: ReadonlyMap<string, string>;
    mapsEveryChunk: boolean;
  }
): Record<string, string> {
  const imports = new Map<string, string>();
  const served = (file: string) => localizedUrls.get(file) ?? `/${file}`;
  if (mapsEveryChunk) {
    for (const [file, url] of localizedUrls) imports.set(`/${file}`, url);
  }
  const files = new Set(chunks.map((chunk) => chunk.fileName));
  for (const chunk of chunks) {
    const hash = urlHashes.get(chunk.fileName);
    for (const target of [
      ...(chunk.imports ?? []),
      ...(chunk.dynamicImports ?? []),
    ]) {
      if (!files.has(target)) continue;
      const resolved =
        hash === undefined
          ? `/${target}`
          : `${chunkPrefix}/${locale}/${hash}/${target}`;
      const url = served(target);
      if (resolved !== url) imports.set(resolved, url);
    }
  }
  return Object.fromEntries(
    [...imports].sort(([a], [b]) => compareStrings(a, b))
  );
}

const MODULE_TAG = /<(script|link)\b[^>]*>/gi;

/**
 * A locale's copy of the document: each module script and module preload of
 * a translated chunk loads the locale's copy, and the import map, when it
 * has entries, is the first thing in `<head>`.
 */
function localizeDocument(
  html: string,
  {
    base,
    localizedUrls,
    imports,
  }: {
    base: string;
    localizedUrls: ReadonlyMap<string, string>;
    imports: Record<string, string>;
  }
): string {
  const byUrl = new Map<string, string>();
  for (const [file, url] of localizedUrls) {
    byUrl.set(`/${file}`, url);
    byUrl.set(`${base}${file}`, url);
  }
  const rewritten = html.replace(MODULE_TAG, (tag: string, name: string) => {
    const attribute =
      name.toLowerCase() === 'script'
        ? /\stype\s*=\s*["']?module["'\s>]/i.test(tag) && 'src'
        : /\srel\s*=\s*["']?modulepreload["'\s>]/i.test(tag) && 'href';
    if (!attribute) return tag;
    return tag.replace(
      new RegExp(`(\\s${attribute}\\s*=\\s*)(["'])([^"']*)\\2`, 'i'),
      (match: string, before: string, quote: string, url: string) => {
        const localized = byUrl.get(url);
        return localized ? `${before}${quote}${localized}${quote}` : match;
      }
    );
  });
  if (!Object.keys(imports).length) return rewritten;
  const script = `<script type="importmap">${JSON.stringify({ imports }).replace(/</g, '\\u003c')}</script>`;
  const head = /<head\b[^>]*>/i.exec(rewritten);
  if (head) {
    const at = head.index + head[0].length;
    return rewritten.slice(0, at) + script + rewritten.slice(at);
  }
  const firstScript = rewritten.search(/<script\b/i);
  return firstScript === -1
    ? script + rewritten
    : rewritten.slice(0, firstScript) + script + rewritten.slice(firstScript);
}

function findDocument(bundle: SpliceBundle): SpliceAsset | undefined {
  const documents = Object.values(bundle)
    .filter(
      (file): file is SpliceAsset =>
        file.type === 'asset' &&
        typeof (file as SpliceAsset).fileName === 'string' &&
        (file as SpliceAsset).fileName.endsWith('.html')
    )
    .sort((a, b) => compareStrings(a.fileName, b.fileName));
  return (
    documents.find((file) => file.fileName === 'index.html') ?? documents[0]
  );
}

function isChunk(file: { type: string }): file is SpliceChunk {
  return (
    file.type === 'chunk' &&
    typeof (file as SpliceChunk).code === 'string' &&
    JS_FILE.test((file as SpliceChunk).fileName)
  );
}

function hashContent(content: string): string {
  return createHash('sha256')
    .update(content)
    .digest('base64url')
    .slice(0, CONTENT_HASH_LENGTH);
}

function stripLeadingSlash(value: string): string {
  return value.replace(/^\/+/, '');
}
