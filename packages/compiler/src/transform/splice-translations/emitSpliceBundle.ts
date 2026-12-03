import { createHash } from 'node:crypto';
import path from 'node:path';
import traverse from '@babel/traverse';
import { validateMessageTree, type MessageTree } from '@generaltranslation/icu';
import { checkTranslation } from '@generaltranslation/icu/convert';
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
  type Replacement,
} from '../chunk-translations/chunkSourceMap';
import { loadTranslationFiles } from '../chunk-translations/loadTranslationFiles';
import {
  hydrateSpliceDefaults,
  type SpliceLiveSwitchSettings,
  type SpliceTranslationsState,
} from './resolveSpliceConfig';
import {
  compareStrings,
  computeChunkId,
  formatSpliceHeader,
  parseChunkAst,
  replaceSlotPlaceholders,
  stringifySlots,
} from './rewriteSpliceChunk';
import { SLOT_PLACEHOLDER_PREFIX } from './slotPlaceholders';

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
  /** Target-locale messages that do not match their source, as `locale: hash (problem)`, which render the default locale */
  invalidTranslations: string[];
};

type SpliceBootstrapConfig = {
  locale: string;
  defaultLocale: string;
  cookieName: string;
  enableI18nCookieName: string;
};

type LiveSwitchBootstrapConfig = SpliceBootstrapConfig & {
  locales?: readonly string[];
  callee: string;
  slotsPrefix: string;
  switchPath: string | null;
  maxBatch: number;
  staticDocument: boolean;
  sharedEntry?: boolean;
};

const CONTENT_HASH_LENGTH = 12;
const JS_FILE = /\.[cm]?js$/;

const createUnreplacedPlaceholderError = (file: string) =>
  createDiagnosticMessage({
    source: '@generaltranslation/compiler',
    severity: 'Error',
    whatHappened: `The chunk ${file} still contains an unreplaced splice slot placeholder`,
    why: 'a slot placeholder survived chunk rewriting and would render literally at runtime',
    fix: 'Rebuild without plugins that inject or rewrite slot placeholders after rendering',
  });

const createLostHeaderError = (file: string) =>
  createDiagnosticMessage({
    source: '@generaltranslation/compiler',
    severity: 'Error',
    whatHappened: `The chunk ${file} lost the header of its spliced translations`,
    why: 'a plugin that ran after the General Translation plugin rewrote the start of the chunk',
    fix: 'Do not rewrite chunks that hold spliced translations after the bundle is generated',
  });

const createImportCycleError = (cycle: readonly string[]) =>
  createDiagnosticMessage({
    source: '@generaltranslation/compiler',
    severity: 'Error',
    whatHappened: `The chunk ${cycle[0]} holds spliced translations and is part of a circular static import between chunks`,
    why: 'a circular static import can run a function of a spliced chunk before its const __gt table initializes, which throws a ReferenceError at startup',
    fix: 'Break the import cycle, or change manualChunks so chunks with spliced translations do not import each other in a circle',
    details: cycle.join(' -> '),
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
  { base, cspNonce }: { base: string; cspNonce?: string }
): Promise<SpliceBundleResult> {
  const edge = await hydrateSpliceDefaults(state);
  const liveSwitch = edge.liveSwitch;
  const chunks = Object.values(bundle).filter(isChunk);
  const translated = new Map<string, readonly string[]>();
  const chunkIds = new Map<string, string>();
  for (const chunk of chunks) {
    if (
      chunk.code.includes(SLOT_PLACEHOLDER_PREFIX) &&
      replaceSlotPlaceholders(chunk.code, chunk.fileName, state) !== null
    ) {
      throw new Error(createUnreplacedPlaceholderError(chunk.fileName));
    }
    const rendered = chunk.preliminaryFileName ?? chunk.fileName;
    const slotHashes =
      state.chunkSlots.get(rendered) ?? state.chunkSlots.get(chunk.fileName);
    if (!slotHashes) continue;
    if (rendered !== chunk.fileName) {
      state.chunkSlots.delete(rendered);
      state.chunkSlots.set(chunk.fileName, slotHashes);
    }
    translated.set(chunk.fileName, slotHashes);
    if (liveSwitch) {
      chunkIds.set(chunk.fileName, computeChunkId(slotHashes));
    }
  }
  const files = [...translated.keys()].sort(compareStrings);
  const cycle = findImportCycle(chunks, files);
  if (cycle) throw new Error(createImportCycleError(cycle));

  const allLocales = [state.defaultLocale, ...state.targetLocales];
  const htmlDocuments = findDocuments(bundle);
  const primaryHtml = findPrimaryDocument(htmlDocuments);
  const dynamicImportWrapped = liveSwitch
    ? wrapDynamicImportsForLiveSwitch(bundle, chunks, chunkIds, liveSwitch)
    : new Set<string>();

  let bootstrapModuleFile: string | undefined;
  let bootstrapModuleSource: string | undefined;
  if (liveSwitch && htmlDocuments.length === 0 && files.length > 0) {
    const bootstrapBody = renderLiveSwitchScript({
      locale: state.defaultLocale,
      defaultLocale: state.defaultLocale,
      locales: allLocales,
      cookieName: state.cookieName,
      enableI18nCookieName: state.enableI18nCookieName,
      callee: liveSwitch.callee,
      slotsPrefix: liveSwitch.slotsPrefix,
      switchPath: state.emit === 'static' ? null : liveSwitch.switchPath,
      maxBatch: liveSwitch.maxBatch,
      staticDocument: false,
      sharedEntry: true,
    });
    bootstrapModuleSource = `if(typeof window!=="undefined"&&!window.__gtLive)${bootstrapBody}\n`;
    const firstDir = path.posix.dirname(files[0]);
    const bootstrapHash = hashContent(bootstrapModuleSource);
    bootstrapModuleFile =
      firstDir === '.'
        ? `gt-live-switch-${bootstrapHash}.js`
        : `${firstDir}/gt-live-switch-${bootstrapHash}.js`;
    context.emitFile({
      type: 'asset',
      fileName: bootstrapModuleFile,
      source: bootstrapModuleSource,
    });
    for (const wrappedFile of dynamicImportWrapped) {
      if (translated.has(wrappedFile)) continue;
      const chunk = bundle[wrappedFile] as SpliceChunk;
      const importLine = `import${JSON.stringify(bootstrapModuleSpecifier(wrappedFile, bootstrapModuleFile, base))};\n`;
      writePrefix(bundle, chunk, importLine);
    }
  }

  const bodyHashes = new Map<string, string>();
  for (const file of files) {
    const chunk = bundle[file] as SpliceChunk;
    const slotHashes = translated.get(file)!;
    const header = formatSpliceHeader(state, slotHashes);
    const importLine =
      bootstrapModuleFile !== undefined
        ? `import${JSON.stringify(bootstrapModuleSpecifier(file, bootstrapModuleFile, base))};\n`
        : '';
    writeHeader(bundle, chunk, header, importLine);
    bodyHashes.set(file, hashContent(chunk.code.slice(header.length)));
  }
  const headerLocation = findHeaderLocation(
    files.map((file) => bundle[file] as SpliceChunk),
    edge.headerDeclaration
  );

  const table = loadTranslationFiles(state.output, state.targetLocales);
  const missingLocales = state.targetLocales.filter((locale) => !table[locale]);
  const invalidTranslations: string[] = [];
  const headersDir = stripLeadingSlash(edge.headersPrefix);
  const emitted = new Set<string>();
  const chunkEntries: Record<string, GTChunkEntry> = {};
  for (const file of files) {
    chunkEntries[`/${file}`] = liveSwitch
      ? {
          id: chunkIds.get(file)!,
          slots: translated.get(file)!.length,
          locales: {},
        }
      : { locales: {} };
  }
  // With one hash per locale, every untranslated chunk and JavaScript asset, such as a worker, is served under each locale's prefix too, so relative URLs between localized chunks resolve
  const passthroughFiles =
    state.hashStrategy === 'locale' && files.length
      ? [
          ...new Set([
            ...Object.entries(bundle)
              .filter(
                ([file, output]) =>
                  !translated.has(file) &&
                  (isChunk(output) ||
                    (output.type === 'asset' && JS_FILE.test(file)))
              )
              .map(([file]) => file),
            ...(bootstrapModuleFile !== undefined ? [bootstrapModuleFile] : []),
          ]),
        ].sort(compareStrings)
      : [];
  // A passthrough asset, such as `assets/worker.js`, keeps its name across builds, so its bytes go into the locale hash
  const passthroughHashes = passthroughFiles.map((file) => {
    const output = bundle[file];
    const content =
      output === undefined
        ? (bootstrapModuleSource ?? '')
        : isChunk(output)
          ? output.code
          : (output as SpliceAsset).source;
    return `/${file}\n${hashContent(content)}`;
  });
  if (liveSwitch) {
    const defaultHeaders = files.map((file) => {
      const slots = translated
        .get(file)!
        .map((hash) => state.slots.get(hash)?.defaultValue ?? null);
      const json = stringifySlots(slots);
      const bodyHash = bodyHashes.get(file) ?? '';
      return {
        file,
        json,
        headerHash: hashContent(json),
        chunkHash: hashContent(`${bodyHash}\n${json}`),
      };
    });
    const defaultLocaleHash =
      state.hashStrategy === 'locale'
        ? hashContent(
            [
              ...defaultHeaders.map(
                ({ file, chunkHash, json }) => `/${file}\n${chunkHash}\n${json}`
              ),
              ...passthroughHashes,
            ].join('\n')
          )
        : undefined;
    for (const { file, json, headerHash, chunkHash } of defaultHeaders) {
      const headerFile = `${headersDir}/${state.defaultLocale}/${headerHash}.json`;
      if (!emitted.has(headerFile)) {
        emitted.add(headerFile);
        context.emitFile({ type: 'asset', fileName: headerFile, source: json });
      }
      chunkEntries[`/${file}`].locales[state.defaultLocale] = {
        hash: defaultLocaleHash ?? chunkHash,
        headerFile: `/${headerFile}`,
      };
    }
  }
  // The hash in the URL of each localized chunk, by locale
  const urlHashes = new Map<string, Map<string, string>>();
  for (const locale of state.targetLocales) {
    const translations = table[locale] ?? {};
    const headers = files.map((file) => {
      const slots = translated.get(file)!.map((hash) => {
        const translation = translations[hash];
        const slot = state.slots.get(hash);
        if (slot?.kind !== 'tree') return translation ?? null;
        const source = slot.defaultValue as MessageTree;
        if (translation !== undefined) {
          const problem = findTranslationProblem(source, translation);
          if (problem === undefined) return translation;
          invalidTranslations.push(`${locale}: ${hash} (${problem})`);
        }
        return { $f: source };
      });
      const json = stringifySlots(slots);
      const bodyHash = bodyHashes.get(file) ?? '';
      return {
        file,
        json,
        headerHash: hashContent(json),
        chunkHash: hashContent(`${bodyHash}\n${json}`),
      };
    });
    const localeHash =
      state.hashStrategy === 'locale'
        ? hashContent(
            [
              ...headers.map(
                ({ file, chunkHash, json }) => `/${file}\n${chunkHash}\n${json}`
              ),
              ...passthroughHashes,
            ].join('\n')
          )
        : undefined;
    const hashes = new Map<string, string>();
    for (const { file, json, headerHash, chunkHash } of headers) {
      const headerFile = `${headersDir}/${locale}/${headerHash}.json`;
      if (!emitted.has(headerFile)) {
        emitted.add(headerFile);
        context.emitFile({ type: 'asset', fileName: headerFile, source: json });
      }
      const urlHash = localeHash ?? chunkHash;
      hashes.set(file, urlHash);
      chunkEntries[`/${file}`].locales[locale] = {
        hash: urlHash,
        headerFile: `/${headerFile}`,
      };
    }
    if (localeHash !== undefined) {
      for (const file of passthroughFiles) hashes.set(file, localeHash);
    }
    urlHashes.set(locale, hashes);
  }

  const documents: Record<string, string> = {};
  if (
    htmlDocuments.length > 0 &&
    (state.documents === 'spa' || liveSwitch !== null)
  ) {
    const makeBootstrapScript = (
      locale: string,
      {
        staticDocument,
        sharedEntry,
      }: { staticDocument: boolean; sharedEntry: boolean }
    ): string | undefined => {
      if (liveSwitch) {
        return renderLiveSwitchScript({
          locale,
          defaultLocale: state.defaultLocale,
          locales: allLocales,
          cookieName: state.cookieName,
          enableI18nCookieName: state.enableI18nCookieName,
          callee: liveSwitch.callee,
          slotsPrefix: liveSwitch.slotsPrefix,
          switchPath: state.emit === 'static' ? null : liveSwitch.switchPath,
          maxBatch: liveSwitch.maxBatch,
          staticDocument,
          sharedEntry,
        });
      }
      // gt-edge reads the enable-i18n cookie itself, so without liveSwitch only static documents navigate between locales
      return staticDocument
        ? renderSpliceBootstrapScript({
            locale,
            defaultLocale: state.defaultLocale,
            cookieName: state.cookieName,
            enableI18nCookieName: state.enableI18nCookieName,
          })
        : undefined;
    };
    const readHtmlSource = (asset: SpliceAsset) =>
      typeof asset.source === 'string'
        ? asset.source
        : new TextDecoder().decode(asset.source);
    if (state.documents === 'spa' && primaryHtml) {
      const source = readHtmlSource(primaryHtml);
      const staticDocument = state.emit === 'static';
      primaryHtml.source = localizeDocument(source, {
        base,
        localizedUrls: new Map(),
        imports: {},
        bootstrapScript: makeBootstrapScript(state.defaultLocale, {
          staticDocument,
          sharedEntry: false,
        }),
        cspNonce,
      });
      documents[state.defaultLocale] = `/${primaryHtml.fileName}`;
      for (const locale of state.targetLocales) {
        const localizedUrls = new Map(
          [...urlHashes.get(locale)!].map(([file, hash]) => [
            file,
            `${edge.chunkPrefix}/${locale}/${hash}/${file}`,
          ])
        );
        const localized = localizeDocument(source, {
          base,
          localizedUrls,
          imports: createImportMap(chunks, localizedUrls, {
            chunkPrefix: edge.chunkPrefix,
            locale,
            urlHashes: urlHashes.get(locale)!,
            mapsEveryChunk: state.hashStrategy === 'chunk',
          }),
          bootstrapScript: makeBootstrapScript(locale, {
            staticDocument,
            sharedEntry: false,
          }),
          cspNonce,
        });
        const fileName = `${headersDir}/${locale}/${primaryHtml.fileName}`;
        context.emitFile({ type: 'asset', fileName, source: localized });
        documents[locale] = `/${fileName}`;
      }
    }
    if (liveSwitch !== null) {
      for (const doc of htmlDocuments) {
        if (state.documents === 'spa' && doc === primaryHtml) continue;
        const source = readHtmlSource(doc);
        doc.source = localizeDocument(source, {
          base,
          localizedUrls: new Map(),
          imports: {},
          bootstrapScript: makeBootstrapScript(state.defaultLocale, {
            staticDocument: false,
            sharedEntry: true,
          }),
          cspNonce,
        });
      }
    }
  }

  const buildId = createHash('sha256')
    .update(JSON.stringify({ chunks: chunkEntries, documents }))
    .digest('hex')
    .slice(0, 16);
  const { defineManifest } = await import('gt-edge');
  const input: GTSpliceManifestInput = {
    version: 1,
    defaultLocale: state.defaultLocale,
    locales: allLocales,
    chunkPrefix: edge.chunkPrefix,
    headersPrefix: edge.headersPrefix,
    headerDeclaration: edge.headerDeclaration,
    headerLocation,
    routing: state.routing,
    cookieName: state.cookieName,
    enableI18nCookieName: state.enableI18nCookieName,
    localeHeader: edge.localeHeader,
    chunks: chunkEntries,
    passthroughChunks: passthroughFiles.map((file) => `/${file}`),
    documents,
    liveSwitch,
    buildId,
  };
  const manifest = defineManifest(input);
  context.emitFile({
    type: 'asset',
    fileName: `${headersDir}/manifest.json`,
    source: `${JSON.stringify(manifest, null, 2)}\n`,
  });
  return {
    manifest,
    missingLocales,
    invalidTranslations: [...new Set(invalidTranslations)],
  };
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
  const { headersPrefix } = await hydrateSpliceDefaults(state);
  const manifestPath = `${headersPrefix}/manifest.json`;
  await verifyBuildOutput({
    distDir: outDir,
    manifestPath,
    throwOnError: true,
  });
  if (state.emit !== 'static') return undefined;
  return materializeStatic({ distDir: outDir, manifestPath });
}

/**
 * Why a target locale's message cannot take its source's place, or
 * undefined when it can: a malformed tree, or one that does not match the
 * source's variables, which would throw or render wrong where it is read.
 */
function findTranslationProblem(
  source: MessageTree,
  translation: unknown
): string | undefined {
  const invalid = validateMessageTree(translation);
  if (invalid) return invalid.message;
  try {
    return checkTranslation(source, {
      tree: translation as MessageTree,
      formats: {},
    });
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function relativeModuleImport(fromFile: string, toFile: string): string {
  const rel = path.posix.relative(path.posix.dirname(fromFile), toFile);
  return rel.startsWith('.') ? rel : `./${rel}`;
}

function bootstrapModuleSpecifier(
  fromFile: string,
  bootstrapFile: string,
  base: string
): string {
  if (base.startsWith('/')) {
    const prefix = base.endsWith('/') ? base : `${base}/`;
    return `${prefix}${stripLeadingSlash(bootstrapFile)}`;
  }
  return relativeModuleImport(fromFile, bootstrapFile);
}

function writePrefix(bundle: SpliceBundle, chunk: SpliceChunk, prefix: string) {
  if (prefix === '' || chunk.code.startsWith(prefix)) return;
  const code = chunk.code;
  chunk.code = prefix + code;
  moveChunkMap(bundle, chunk, code, [{ start: 0, end: 0, content: prefix }]);
}

/** Writes `header` (and optional hoisted bootstrap import) before a chunk's code, shifting its source map. */
function writeHeader(
  bundle: SpliceBundle,
  chunk: SpliceChunk,
  header: string,
  bootstrapImport = ''
) {
  if (chunk.code.startsWith(header)) {
    if (
      bootstrapImport !== '' &&
      !chunk.code.startsWith(header + bootstrapImport)
    ) {
      const code = chunk.code;
      chunk.code = header + bootstrapImport + code.slice(header.length);
      moveChunkMap(bundle, chunk, code, [
        {
          start: header.length,
          end: header.length,
          content: bootstrapImport,
        },
      ]);
    }
    return;
  }
  const code = chunk.code;
  const prefix = header + bootstrapImport;
  chunk.code = prefix + code;
  moveChunkMap(bundle, chunk, code, [{ start: 0, end: 0, content: prefix }]);
}

function resolveChunkImport(
  importerFileName: string,
  specifier: string
): string | undefined {
  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    return path.posix.join(path.posix.dirname(importerFileName), specifier);
  }
  if (specifier.startsWith('/')) {
    return path.posix.normalize(specifier.slice(1));
  }
  return undefined;
}

/**
 * Wraps static-specifier `import(...)` expressions targeting chunks that reach
 * at least one translated chunk so post-switch lazy loads pre-fetch slots in
 * parallel with the JS chunk.
 */
function wrapDynamicImportsForLiveSwitch(
  bundle: SpliceBundle,
  chunks: readonly SpliceChunk[],
  chunkIds: ReadonlyMap<string, string>,
  liveSwitch: SpliceLiveSwitchSettings
): Set<string> {
  const wrappedFiles = new Set<string>();
  const staticGraph = new Map<string, readonly string[]>(
    chunks.map((chunk) => [chunk.fileName, chunk.imports ?? []])
  );
  const reachableFilesByChunk = new Map<string, ReadonlySet<string>>();
  const getReachableFiles = (startFile: string): ReadonlySet<string> => {
    const cached = reachableFilesByChunk.get(startFile);
    if (cached !== undefined) return cached;
    const visited = new Set<string>();
    const stack = [startFile];
    while (stack.length) {
      const file = stack.pop()!;
      if (visited.has(file)) continue;
      visited.add(file);
      const imports = staticGraph.get(file);
      if (imports) {
        for (const dep of imports) {
          if (!visited.has(dep)) stack.push(dep);
        }
      }
    }
    reachableFilesByChunk.set(startFile, visited);
    return visited;
  };
  const getNewTranslatedIds = (
    importerFile: string,
    targetFile: string
  ): string[] => {
    const loaded = getReachableFiles(importerFile);
    const ids = new Set<string>();
    for (const file of getReachableFiles(targetFile)) {
      if (loaded.has(file)) continue;
      const id = chunkIds.get(file);
      if (id !== undefined) ids.add(id);
    }
    return [...ids].sort(compareStrings);
  };

  const callee = liveSwitch.callee;
  for (const chunk of chunks) {
    const dynamicTargets = chunk.dynamicImports;
    if (!dynamicTargets?.length) continue;
    if (
      !dynamicTargets.some(
        (target) => getNewTranslatedIds(chunk.fileName, target).length > 0
      )
    ) {
      continue;
    }
    const ast = parseChunkAst(chunk.code);
    const spans: Array<{ start: number; end: number; ids: string[] }> = [];
    traverse(ast, {
      CallExpression(callPath) {
        const { node } = callPath;
        if (node.callee.type !== 'Import') return;
        const firstArg = node.arguments[0];
        if (!firstArg || firstArg.type !== 'StringLiteral') return;
        if (node.start == null || node.end == null) return;
        const resolved = resolveChunkImport(chunk.fileName, firstArg.value);
        if (!resolved || !staticGraph.has(resolved)) return;
        const ids = getNewTranslatedIds(chunk.fileName, resolved);
        if (!ids.length) return;
        spans.push({ start: node.start, end: node.end, ids });
      },
    });
    if (!spans.length) continue;
    spans.sort((a, b) => a.start - b.start);
    const replacements: Replacement[] = [];
    let rewritten = '';
    let cursor = 0;
    for (const { start, end, ids } of spans) {
      if (start < cursor) continue;
      const open = `${callee}.i(()=>`;
      const close = `,${JSON.stringify(ids)})`;
      rewritten +=
        chunk.code.slice(cursor, start) +
        open +
        chunk.code.slice(start, end) +
        close;
      replacements.push(
        { start, end: start, content: open },
        { start: end, end: end, content: close }
      );
      cursor = end;
    }
    if (!replacements.length) continue;
    rewritten += chunk.code.slice(cursor);
    const original = chunk.code;
    chunk.code = rewritten;
    moveChunkMap(bundle, chunk, original, replacements);
    wrappedFiles.add(chunk.fileName);
  }
  return wrappedFiles;
}

/**
 * A static import cycle between chunks that passes through one of `files`,
 * as the chunks from that file back to itself, found in linear time from the
 * graph's strongly connected components.
 */
function findImportCycle(
  chunks: readonly SpliceChunk[],
  files: readonly string[]
): string[] | undefined {
  const graph = new Map<string, readonly string[]>(
    chunks.map((chunk) => [chunk.fileName, chunk.imports ?? []])
  );
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const component = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  let components = 0;
  const enter = (file: string) => {
    index.set(file, index.size);
    low.set(file, index.get(file)!);
    stack.push(file);
    onStack.add(file);
  };
  for (const root of graph.keys()) {
    if (index.has(root)) continue;
    enter(root);
    const work: [file: string, next: number][] = [[root, 0]];
    while (work.length) {
      const frame = work[work.length - 1];
      const [file, next] = frame;
      const targets = graph.get(file)!;
      if (next < targets.length) {
        frame[1]++;
        const target = targets[next];
        if (!graph.has(target)) continue;
        if (!index.has(target)) {
          enter(target);
          work.push([target, 0]);
        } else if (onStack.has(target)) {
          low.set(file, Math.min(low.get(file)!, index.get(target)!));
        }
        continue;
      }
      work.pop();
      if (work.length) {
        const parent = work[work.length - 1][0];
        low.set(parent, Math.min(low.get(parent)!, low.get(file)!));
      }
      if (low.get(file) !== index.get(file)) continue;
      let member: string;
      do {
        member = stack.pop()!;
        onStack.delete(member);
        component.set(member, components);
      } while (member !== file);
      components++;
    }
  }

  for (const start of files) {
    const id = component.get(start);
    const previous = new Map<string, string>();
    const queue = [start];
    for (let i = 0; i < queue.length; i++) {
      const file = queue[i];
      for (const target of graph.get(file)!) {
        if (component.get(target) !== id) continue;
        if (target === start) {
          const cycle = [start, file];
          for (let at = file; at !== start; ) {
            at = previous.get(at)!;
            cycle.push(at);
          }
          return cycle.reverse();
        }
        if (previous.has(target)) continue;
        previous.set(target, file);
        queue.push(target);
      }
    }
  }
  return undefined;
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

type HtmlAttr = {
  name: string;
  value: string;
  valueStart: number;
  valueEnd: number;
};

type HtmlEdit = {
  start: number;
  end: number;
  replacement: string;
};

/**
 * A locale's copy of the document: each module script and module preload of
 * a translated chunk loads the locale's copy, and the import map (and static
 * locale bootstrap, when present) is injected at the start of `<head>`, with
 * `cspNonce`, or else the nonce of the document's first script with one.
 * Uses a comment- and raw-text-aware HTML scan so tags inside comments or
 * script bodies are never rewritten.
 */
function localizeDocument(
  html: string,
  {
    base,
    localizedUrls,
    imports,
    bootstrapScript,
    cspNonce,
  }: {
    base: string;
    localizedUrls: ReadonlyMap<string, string>;
    imports: Record<string, string>;
    bootstrapScript?: string;
    cspNonce?: string;
  }
): string {
  const byUrl = new Map<string, string>();
  for (const [file, url] of localizedUrls) {
    byUrl.set(`/${file}`, url);
    byUrl.set(`${base}${file}`, url);
  }

  const edits: HtmlEdit[] = [];
  let headInsertAt = -1;
  let firstScriptAt = -1;
  let scriptNonce: string | undefined;
  const length = html.length;
  let i = 0;

  while (i < length) {
    const lt = html.indexOf('<', i);
    if (lt === -1) break;
    i = lt;

    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4);
      i = end === -1 ? length : end + 3;
      continue;
    }
    if (html.startsWith('<![CDATA[', i)) {
      const end = html.indexOf(']]>', i + 9);
      i = end === -1 ? length : end + 3;
      continue;
    }
    if (html.startsWith('<!', i) || html.startsWith('<?', i)) {
      const end = html.indexOf('>', i + 2);
      i = end === -1 ? length : end + 1;
      continue;
    }
    if (html[i + 1] === '/') {
      const end = html.indexOf('>', i + 2);
      i = end === -1 ? length : end + 1;
      continue;
    }

    const nameStart = i + 1;
    let nameEnd = nameStart;
    while (nameEnd < length && isHtmlTagNameChar(html.charCodeAt(nameEnd))) {
      nameEnd++;
    }
    if (nameEnd === nameStart) {
      i++;
      continue;
    }
    const tagName = html.slice(nameStart, nameEnd).toLowerCase();
    const { attrs, tagEnd } = parseHtmlTagAttributes(html, nameEnd);
    const afterTag = tagEnd === -1 ? length : tagEnd + 1;

    if (tagName === 'head' && headInsertAt === -1) {
      headInsertAt = afterTag;
    }
    if (tagName === 'script' && firstScriptAt === -1) firstScriptAt = lt;
    if (tagName === 'script' && scriptNonce === undefined) {
      scriptNonce = attrs.find((attr) => attr.name === 'nonce')?.value;
    }

    if (tagName === 'script') {
      const typeAttr = attrs.find((attr) => attr.name === 'type');
      if (typeAttr?.value.trim().toLowerCase() === 'module') {
        const srcAttr = attrs.find((attr) => attr.name === 'src');
        const localized = srcAttr ? byUrl.get(srcAttr.value) : undefined;
        if (srcAttr && localized) {
          edits.push({
            start: srcAttr.valueStart,
            end: srcAttr.valueEnd,
            replacement: localized,
          });
        }
      }
      i = skipRawHtmlElement(html, afterTag, 'script');
      continue;
    }

    if (tagName === 'style') {
      i = skipRawHtmlElement(html, afterTag, 'style');
      continue;
    }

    if (tagName === 'link') {
      const relAttr = attrs.find((attr) => attr.name === 'rel');
      const isModulePreload =
        relAttr !== undefined &&
        relAttr.value.toLowerCase().split(/\s+/).includes('modulepreload');
      if (isModulePreload) {
        const hrefAttr = attrs.find((attr) => attr.name === 'href');
        const localized = hrefAttr ? byUrl.get(hrefAttr.value) : undefined;
        if (hrefAttr && localized) {
          edits.push({
            start: hrefAttr.valueStart,
            end: hrefAttr.valueEnd,
            replacement: localized,
          });
        }
      }
    }

    i = afterTag;
  }

  const nonce =
    cspNonce !== undefined
      ? escapeHtmlAttr(cspNonce)
      : scriptNonce?.replace(/"/g, '&quot;');
  const nonceAttr = nonce ? ` nonce="${nonce}"` : '';
  let injected = '';
  if (Object.keys(imports).length) {
    injected += `<script type="importmap"${nonceAttr}>${escapeInlineJson({ imports })}</script>`;
  }
  if (bootstrapScript) {
    injected += `<script${nonceAttr}>${bootstrapScript}</script>`;
  }
  if (injected) {
    const insertAt =
      headInsertAt !== -1
        ? headInsertAt
        : firstScriptAt !== -1
          ? firstScriptAt
          : 0;
    edits.push({ start: insertAt, end: insertAt, replacement: injected });
  }

  if (!edits.length) return html;
  edits.sort((a, b) => b.start - a.start || b.end - a.end);
  let result = html;
  for (const edit of edits) {
    result =
      result.slice(0, edit.start) + edit.replacement + result.slice(edit.end);
  }
  return result;
}

function renderSpliceBootstrapScript(config: SpliceBootstrapConfig): string {
  const def = escapeInlineJson(config.defaultLocale);
  const loc = escapeInlineJson(config.locale);
  const cookie = escapeInlineJson(
    `${config.cookieName}=${encodeURIComponent(config.locale)};path=/;SameSite=Lax`
  );
  const disabled = `/(?:^|;\\s*)${escapeRegExp(config.enableI18nCookieName)}=false(?:;|$)/`;
  const saved = `/(?:^|;\\s*)${escapeRegExp(config.cookieName)}=([^;]*)/`;
  return (
    `if(!${disabled}.test(document.cookie)){document.cookie=${cookie};window.__gtL=${loc};}` +
    `else{var m=${saved}.exec(document.cookie);if(m)try{window.__gtL=decodeURIComponent(m[1]);}catch(e){}}` +
    `window.__gtR=function(s){` +
    `var t=s.enableI18n?s.locale:${def},l=location,p=l.pathname;` +
    `if(${loc}!==${def}){var pre="/"+${loc};if(p===pre)p="/";else if(p.indexOf(pre+"/")===0)p=p.slice(pre.length);}` +
    `if(p[0]!=="/")p="/"+p;` +
    `var n=(t===${def}?p:"/"+t+p)+l.search+l.hash;` +
    `if(n!==l.pathname+l.search+l.hash)l.assign(n);else l.reload();` +
    `};`
  );
}

export function renderLiveSwitchScript(
  config: LiveSwitchBootstrapConfig
): string {
  const def = escapeInlineJson(config.defaultLocale);
  const init = escapeInlineJson(config.locale);
  const locales = escapeInlineJson(config.locales ?? [config.defaultLocale]);
  const slotsPrefix = escapeInlineJson(config.slotsPrefix);
  const switchPath =
    config.switchPath === null ? 'null' : escapeInlineJson(config.switchPath);
  const maxBatch = String(config.maxBatch);
  const staticDocument = config.staticDocument ? '1' : '0';
  const sharedEntry = config.sharedEntry ? '1' : '0';
  const cookie = escapeInlineJson(
    `${config.cookieName}=${encodeURIComponent(config.locale)};path=/;SameSite=Lax`
  );
  const disabled = `/(?:^|;\\s*)${escapeRegExp(config.enableI18nCookieName)}=false(?:;|$)/`;
  const saved = `/(?:^|;\\s*)${escapeRegExp(config.cookieName)}=([^;]*)/`;
  return (
    `(function(){` +
    `var D=${def},I=${init},S=${staticDocument},R=${sharedEntry},L=${locales},P=${slotsPrefix},W=${switchPath},B=${maxBatch};` +
    `var C=typeof document!=="undefined"?document.cookie:"",E=!${disabled}.test(C),A=I;` +
    `if(!E){var m=${saved}.exec(C);if(m)try{var d=decodeURIComponent(m[1]);if(d&&(!R||L.indexOf(d)!==-1)){A=d;if(S||R)window.__gtL=d;}}catch(e){}if(typeof document!=="undefined"&&document.documentElement)document.documentElement.lang=D;}` +
    `else if(S){document.cookie=${cookie};window.__gtL=I;}` +
    `else if(R){var m=${saved}.exec(C);if(m)try{var d=decodeURIComponent(m[1]);if(d&&L.indexOf(d)!==-1){A=d;window.__gtL=d;}}catch(e){}if(A!==I&&typeof document!=="undefined"&&document.documentElement)document.documentElement.lang=A;}` +
    `var cur=E?A:D,al=I,cl=A,ce=E,ca=Object.create(null),rg=Object.create(null),inf=Object.create(null),sb=new Set(),vr=0,sq=0,sl,eo;` +
    `function sy(){for(var id in rg){var ls=rg[id];for(var j=0;j<ls.length;j++)if(ls[j].l!==cur)return;}al=cur;}` +
    `function nt(){vr++;sb.forEach(function(f){f();});}` +
    `function fb(tl,en){if(!S){location.reload();return;}var t=en?tl:D,l=location,p=l.pathname;` +
    `if(I!==D){var pre="/"+I;if(p===pre)p="/";else if(p.indexOf(pre+"/")===0)p=p.slice(pre.length);}` +
    `if(p[0]!=="/")p="/"+p;var n=(t===D?p:"/"+t+p)+l.search+l.hash;if(n!==l.pathname+l.search+l.hash)l.assign(n);else l.reload();}` +
    `function pt(e,nx,lc){if(!Array.isArray(nx)||nx.length!==e.s.length)return false;for(var i=0;i<nx.length;i++)e.s[i]=nx[i];e.l=lc;return true;}` +
    `function ap(lc,ids){var mp=ca[lc];if(!mp)return false;for(var i=0;i<ids.length;i++){var id=ids[i],ls=rg[id];if(!ls)continue;var nx=mp[id];for(var j=0;j<ls.length;j++){if(ls[j].l===lc)continue;if(!pt(ls[j],nx,lc))return false;}}return true;}` +
    `function f1(lc,id){return fetch(P+"/"+encodeURIComponent(lc)+"/"+encodeURIComponent(id)+".json").then(function(r){if(!r.ok)throw new Error("slot "+r.status);return r.json();}).then(function(a){if(!Array.isArray(a))throw new Error("slot format");(ca[lc]||(ca[lc]=Object.create(null)))[id]=a;});}` +
    `function fB(lc,bt){return fetch(W+"?locale="+encodeURIComponent(lc)+"&chunks="+bt.map(encodeURIComponent).join(",")).then(function(r){if(r.status===404||r.status===405)return Promise.all(bt.map(function(id){return f1(lc,id);}));if(!r.ok)throw new Error("switch "+r.status);return r.json().then(function(d){var slt=d&&d.slots;if(!slt||typeof slt!=="object")throw new Error("switch format");var mp=ca[lc]||(ca[lc]=Object.create(null));for(var i=0;i<bt.length;i++){var id=bt[i],a=slt[id];if(!Array.isArray(a))throw new Error("missing slot "+id);mp[id]=a;}});});}` +
    `function en(lc,ids){var mp=ca[lc],wt=[],ms=[],sn=Object.create(null);for(var i=0;i<ids.length;i++){var id=ids[i];if(sn[id]||(mp&&mp[id]))continue;sn[id]=1;var k=lc+"\\0"+id;if(inf[k])wt.push(inf[k]);else ms.push(id);}if(ms.length){ms.sort();for(var b=0;b<ms.length;b+=B){var slc=ms.slice(b,b+B),p=W?fB(lc,slc):Promise.all(slc.map(function(id){return f1(lc,id);}));wt.push(p);for(var j=0;j<slc.length;j++){(function(id,pr){var k=lc+"\\0"+id;inf[k]=pr;pr.then(function(){if(inf[k]===pr)delete inf[k];},function(){if(inf[k]===pr)delete inf[k];});})(slc[j],p);}}}return wt.length?Promise.all(wt).then(function(){}):Promise.resolve();}` +
    `function M(id,lc,ar){var mp=ca[lc]||(ca[lc]=Object.create(null));if(!mp[id])mp[id]=ar.slice();var e={s:ar,l:lc};(rg[id]||(rg[id]=[])).push(e);if(cur!==lc){var tg=cur,cd=ca[tg]&&ca[tg][id];if(cd){if(!pt(e,cd,tg))fb(A,eo!==false);else sy();}else{en(tg,[id]).then(function(){if(cur!==tg||e.l===tg)return;var nx=ca[tg]&&ca[tg][id];if(pt(e,nx,tg)){sy();nt();}else fb(A,eo!==false);},function(){if(cur===tg)fb(A,eo!==false);});}}return ar;}` +
    `M.i=function(ld,ids){function go(n){if(cur===I)return ld();var tg=cur;return en(tg,ids).then(function(){if(cur===tg)return ld();if(n<4)return go(n+1);throw new Error("slot switch");},function(err){if(cur!==tg&&n<4)return go(n+1);throw err;});}return go(0);};` +
    `function sw(slc,ll,eb){var ms=++sq,ids=[];for(var id in rg){var ls=rg[id];for(var j=0;j<ls.length;j++){if(ls[j].l!==slc){ids.push(id);break;}}}if(!ids.length&&slc===cur&&ll===cl&&eb===ce){al=slc;return Promise.resolve();}if(sl===undefined)sl=cl;if(eo===undefined&&eb!==ce)eo=ce;cur=slc;A=ll;` +
    `var dn=function(){if(sq!==ms)return;if(ids.length&&!ap(slc,ids)){fb(ll,eb);return;}al=slc;cl=ll;ce=eb;sl=ll;if(eo!==undefined||eb!==true)eo=eb;if(typeof document!=="undefined"&&document.documentElement)document.documentElement.lang=eb?ll:D;nt();};` +
    `var ac=true,mp=ca[slc];for(var i=0;i<ids.length;i++){if(!mp||!mp[ids[i]]){ac=false;break;}}if(ac){dn();return Promise.resolve();}return en(slc,ids).then(dn,function(){if(sq===ms)fb(ll,eb);});}` +
    `window.${config.callee}=M;` +
    `window.__gtLive={` +
    `s:function(l){var eb=eo===undefined?ce:eo;return sw(eb?l:D,l,eb);},` +
    `e:function(b){var eb=Boolean(b);return sw(eb?A:D,A,eb);},` +
    `r:function(s){var eb=s.enableI18n!==false,l=s.locale||A;return sw(eb?l:D,l,eb);},` +
    `u:function(f){sb.add(f);return function(){sb.delete(f);};},` +
    `v:function(){return vr;},` +
    `l:function(){return sl;},` +
    `g:function(){return eo;},` +
    `c:function(){return al;}` +
    `};` +
    `window.__gtR=function(s){return window.__gtLive.r(s);};` +
    `})();`
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeInlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/[\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`);
}

function parseHtmlTagAttributes(
  html: string,
  start: number
): { attrs: HtmlAttr[]; tagEnd: number } {
  const attrs: HtmlAttr[] = [];
  const length = html.length;
  let i = start;

  while (i < length) {
    while (i < length && isHtmlWs(html.charCodeAt(i))) i++;
    if (i >= length) return { attrs, tagEnd: -1 };
    const ch = html[i];
    if (ch === '>') return { attrs, tagEnd: i };
    if (ch === '/' && html[i + 1] === '>') return { attrs, tagEnd: i + 1 };

    const attrNameStart = i;
    while (
      i < length &&
      !isHtmlWs(html.charCodeAt(i)) &&
      html[i] !== '=' &&
      html[i] !== '>' &&
      html[i] !== '/'
    ) {
      i++;
    }
    const name = html.slice(attrNameStart, i).toLowerCase();
    while (i < length && isHtmlWs(html.charCodeAt(i))) i++;
    if (html[i] !== '=') {
      if (name) {
        attrs.push({ name, value: '', valueStart: i, valueEnd: i });
      }
      if (i === attrNameStart) i++;
      continue;
    }
    i++;
    while (i < length && isHtmlWs(html.charCodeAt(i))) i++;
    if (i >= length) return { attrs, tagEnd: -1 };

    let valueStart: number;
    let valueEnd: number;
    if (html[i] === '"' || html[i] === "'") {
      const quote = html[i];
      valueStart = i + 1;
      const close = html.indexOf(quote, valueStart);
      if (close === -1) return { attrs, tagEnd: -1 };
      valueEnd = close;
      i = close + 1;
    } else {
      valueStart = i;
      while (i < length && !isHtmlWs(html.charCodeAt(i)) && html[i] !== '>') {
        i++;
      }
      valueEnd = i;
    }
    if (name) {
      attrs.push({
        name,
        value: html.slice(valueStart, valueEnd),
        valueStart,
        valueEnd,
      });
    }
  }

  return { attrs, tagEnd: -1 };
}

function skipRawHtmlElement(
  html: string,
  start: number,
  tagName: string
): number {
  const lower = html.toLowerCase();
  const needle = `</${tagName}`;
  let searchFrom = start;
  while (searchFrom < html.length) {
    const idx = lower.indexOf(needle, searchFrom);
    if (idx === -1) return html.length;
    const after = idx + needle.length;
    const nextCode = html.charCodeAt(after);
    if (
      after < html.length &&
      (nextCode === 62 || isHtmlWs(nextCode) || nextCode === 47)
    ) {
      const close = html.indexOf('>', after);
      return close === -1 ? html.length : close + 1;
    }
    searchFrom = after;
  }
  return html.length;
}

function isHtmlTagNameChar(code: number): boolean {
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    (code >= 48 && code <= 57) ||
    code === 45
  );
}

function isHtmlWs(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13 || code === 12;
}

function findDocuments(bundle: SpliceBundle): SpliceAsset[] {
  return Object.values(bundle)
    .filter(
      (file): file is SpliceAsset =>
        file.type === 'asset' &&
        typeof (file as SpliceAsset).fileName === 'string' &&
        (file as SpliceAsset).fileName.endsWith('.html')
    )
    .sort((a, b) => compareStrings(a.fileName, b.fileName));
}

function findPrimaryDocument(
  documents: readonly SpliceAsset[]
): SpliceAsset | undefined {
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

function stripLeadingSlash(value: string): string {
  let start = 0;
  while (start < value.length && value.charCodeAt(start) === 47) start++;
  return value.slice(start);
}

function hashContent(content: string | Uint8Array): string {
  return createHash('sha256')
    .update(content)
    .digest('base64url')
    .slice(0, CONTENT_HASH_LENGTH);
}
