import { createHash } from 'node:crypto';
import path from 'node:path';
import traverse from '@babel/traverse';
import { parse as parseHtml, type DefaultTreeAdapterMap } from 'parse5';
import { validateMessageTree, type MessageTree } from '@generaltranslation/icu';
import { checkTranslation } from '@generaltranslation/icu/convert';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import type {
  GTChunkEntry,
  GTSpliceManifest,
  GTSpliceManifestInput,
} from 'gt-edge' with { 'resolution-mode': 'import' };
import {
  moveChunkMap,
  type BundledChunk,
  type Replacement,
} from '../chunk-translations/chunkSourceMap';
import { loadTranslationFiles } from '../chunk-translations/loadTranslationFiles';
import {
  hydrateSpliceDefaults,
  type SpliceEdgeSettings,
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

export type SpliceEmitContext = {
  emitFile(file: { type: 'asset'; fileName: string; source: string }): unknown;
};

type SpliceChunk = BundledChunk & {
  type: 'chunk';
  code: string;
  preliminaryFileName?: string;
  imports?: readonly string[];
  dynamicImports?: readonly string[];
  referencedFiles?: readonly string[];
  viteMetadata?: {
    importedAssets?: Iterable<string>;
    importedCss?: Iterable<string>;
  };
};

type SpliceAsset = {
  type: 'asset';
  fileName: string;
  source: string | Uint8Array;
};

export type SpliceBundle = Record<string, { type: string; source?: unknown }>;

export type SpliceBundleResult = {
  manifest: GTSpliceManifest;
  missingLocales: string[];
  invalidTranslations: string[];
};

type LiveSwitchBootstrapConfig = {
  locale: string;
  defaultLocale: string;
  cookieName: string;
  enableI18nCookieName: string;
  callee: string;
  switchPath: string;
  maxBatch: number;
};

const JS_FILE = /\.[cm]?js$/;

const createUnreplacedPlaceholderError = (file: string) =>
  createDiagnosticMessage({
    source: '@generaltranslation/compiler',
    severity: 'Error',
    whatHappened: `The chunk ${file} still contains an unreplaced splice slot placeholder`,
    why: 'a slot placeholder survived chunk rewriting and would render literally at runtime',
    fix: 'Rebuild without plugins that inject or rewrite slot placeholders after rendering',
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

export async function emitSpliceBundle(
  context: SpliceEmitContext,
  bundle: SpliceBundle,
  state: SpliceTranslationsState,
  { base, cspNonce }: { base: string; cspNonce?: string }
): Promise<SpliceBundleResult> {
  const edge = await hydrateSpliceDefaults(state);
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
    chunkIds.set(chunk.fileName, computeChunkId(slotHashes, chunk.fileName));
  }

  const files = [...translated.keys()].sort(compareStrings);
  const cycle = findImportCycle(chunks, files);
  if (cycle) throw new Error(createImportCycleError(cycle));

  wrapDynamicImports(bundle, chunks, chunkIds, edge.callee);

  const bodyHashes = new Map<string, string>();
  for (const file of files) {
    const chunk = bundle[file] as SpliceChunk;
    const header = formatSpliceHeader(state, translated.get(file)!, file);
    if (!chunk.code.startsWith(header)) {
      const code = chunk.code;
      chunk.code = header + code;
      moveChunkMap(bundle, chunk, code, [
        { start: 0, end: 0, content: header },
      ]);
    }
    bodyHashes.set(file, hashContent(chunk.code.slice(header.length)));
  }

  const table = loadTranslationFiles(state.output, state.targetLocales);
  const missingLocales = state.targetLocales.filter((locale) => !table[locale]);
  const invalidTranslations: string[] = [];
  const headersDir = edge.headersPrefix.replace(/^\/+/, '');
  const emitted = new Set<string>();
  const chunkEntries: Record<string, GTChunkEntry> = {};

  for (const file of files) {
    chunkEntries[`/${file}`] = {
      id: chunkIds.get(file)!,
      slots: translated.get(file)!.length,
      locales: {},
    };
  }

  const emitLocaleHeader = (file: string, locale: string, json: string) => {
    const headerFile = `${headersDir}/${locale}/${hashContent(json)}.json`;
    const chunkHash = hashContent(`${bodyHashes.get(file) ?? ''}\n${json}`);
    if (!emitted.has(headerFile)) {
      emitted.add(headerFile);
      context.emitFile({ type: 'asset', fileName: headerFile, source: json });
    }
    chunkEntries[`/${file}`].locales[locale] = {
      hash: chunkHash,
      headerFile: `/${headerFile}`,
    };
    return chunkHash;
  };

  for (const file of files) {
    const defaultSlots = translated
      .get(file)!
      .map((hash) => state.slots.get(hash)?.defaultValue ?? null);
    emitLocaleHeader(file, state.defaultLocale, stringifySlots(defaultSlots));
  }

  const urlHashes = new Map<string, Map<string, string>>();
  for (const locale of state.targetLocales) {
    const translations = table[locale] ?? {};
    const hashes = new Map<string, string>();
    for (const file of files) {
      const slots = translated.get(file)!.map((hash) => {
        const translation = translations[hash];
        const slot = state.slots.get(hash);
        if (slot?.kind !== 'tree') return translation ?? null;
        const source = slot.defaultValue as MessageTree;
        if (translation !== undefined) {
          const problem = findTranslationProblem(source, translation, locale);
          if (problem === undefined) return translation;
          invalidTranslations.push(`${locale}: ${hash} (${problem})`);
        }
        return { $f: source };
      });
      hashes.set(file, emitLocaleHeader(file, locale, stringifySlots(slots)));
    }
    urlHashes.set(locale, hashes);
  }

  const resolvedNonce = state.cspNonce ?? cspNonce;
  const documents: Record<string, string> = {};
  const htmlDocs = Object.values(bundle)
    .filter(
      (f): f is SpliceAsset =>
        f.type === 'asset' &&
        typeof (f as SpliceAsset).fileName === 'string' &&
        (f as SpliceAsset).fileName.endsWith('.html')
    )
    .sort((a, b) => compareStrings(a.fileName, b.fileName));
  const primaryHtml =
    htmlDocs.find((doc) => doc.fileName === 'index.html') ?? htmlDocs[0];

  if (primaryHtml) {
    const readHtml = (asset: SpliceAsset) =>
      typeof asset.source === 'string'
        ? asset.source
        : new TextDecoder().decode(asset.source);
    const makeScript = (locale: string) =>
      renderLiveSwitchScript({
        locale,
        defaultLocale: state.defaultLocale,
        cookieName: state.cookieName,
        enableI18nCookieName: state.enableI18nCookieName,
        callee: edge.callee,
        switchPath: edge.switchPath,
        maxBatch: edge.maxBatch,
      });

    const source = readHtml(primaryHtml);
    primaryHtml.source = localizeDocument(source, {
      base,
      locale: state.defaultLocale,
      localizedUrls: new Map(),
      imports: {},
      bootstrapScript: makeScript(state.defaultLocale),
      cspNonce: resolvedNonce,
    });
    documents[state.defaultLocale] = `/${primaryHtml.fileName}`;

    for (const locale of state.targetLocales) {
      const localeHashes = urlHashes.get(locale)!;
      const localizedUrls = new Map(
        [...localeHashes].map(([file, hash]) => [
          file,
          `${edge.chunkPrefix}/${locale}/${hash}/${file}`,
        ])
      );
      const fileName = `${headersDir}/${locale}/${primaryHtml.fileName}`;
      context.emitFile({
        type: 'asset',
        fileName,
        source: localizeDocument(source, {
          base,
          locale,
          localizedUrls,
          imports: createImportMap(
            chunks,
            localizedUrls,
            edge,
            locale,
            localeHashes
          ),
          bootstrapScript: makeScript(locale),
          cspNonce: resolvedNonce,
        }),
      });
      documents[locale] = `/${fileName}`;
    }

    for (const doc of htmlDocs) {
      if (doc === primaryHtml) continue;
      doc.source = localizeDocument(readHtml(doc), {
        base,
        locale: state.defaultLocale,
        localizedUrls: new Map(),
        imports: {},
        bootstrapScript: makeScript(state.defaultLocale),
        cspNonce: resolvedNonce,
      });
    }
  }

  const emittedAssets = new Set<string>();
  const emittedUrlTargets = new Set<string>();
  for (const entry of Object.values(bundle)) {
    if (typeof (entry as SpliceAsset).fileName !== 'string') continue;
    const rel = (entry as SpliceAsset).fileName.replace(/^\/+/, '');
    if (entry.type === 'asset') {
      emittedAssets.add(rel);
      emittedUrlTargets.add(rel);
    } else if (entry.type === 'chunk' && !translated.has(rel)) {
      emittedUrlTargets.add(rel);
    }
  }
  const referencedAssets = new Set<string>();
  for (const chunk of chunks) {
    for (const group of [
      chunk.referencedFiles,
      chunk.viteMetadata?.importedAssets,
      chunk.viteMetadata?.importedCss,
    ]) {
      if (!group) continue;
      for (const file of group) {
        const rel = file.replace(/^\/+/, '');
        if (emittedAssets.has(rel)) referencedAssets.add(rel);
      }
    }
    collectModuleRelativeUrlAssets(
      chunk,
      emittedUrlTargets,
      base,
      referencedAssets
    );
  }
  const publicAssets = [...referencedAssets]
    .filter(
      (rel) =>
        !rel.endsWith('.html') &&
        !rel.endsWith('.map') &&
        !rel.split('/').some((seg) => seg.startsWith('.'))
    )
    .map((rel) => `/${rel}`)
    .filter(
      (asset) =>
        asset !== edge.switchPath &&
        asset !== edge.headersPrefix &&
        !asset.startsWith(`${edge.headersPrefix}/`) &&
        asset !== edge.chunkPrefix &&
        !asset.startsWith(`${edge.chunkPrefix}/`)
    )
    .sort(compareStrings);

  const { defineManifest } = await import('gt-edge');
  const input: GTSpliceManifestInput = {
    version: 1,
    defaultLocale: state.defaultLocale,
    locales: [state.defaultLocale, ...state.targetLocales],
    chunkPrefix: edge.chunkPrefix,
    headersPrefix: edge.headersPrefix,
    headerDeclaration: edge.headerDeclaration,
    cookieName: state.cookieName,
    enableI18nCookieName: state.enableI18nCookieName,
    liveSwitch: {
      callee: edge.callee,
      switchPath: edge.switchPath,
      maxBatch: edge.maxBatch,
    },
    documents,
    chunks: chunkEntries,
    publicAssets,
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

function findTranslationProblem(
  source: MessageTree,
  translation: unknown,
  locale: string
): string | undefined {
  const invalid = validateMessageTree(translation);
  if (invalid) return invalid.message;
  try {
    return checkTranslation(
      source,
      {
        tree: translation as MessageTree,
        formats: {},
      },
      { locale }
    );
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function resolveChunkImport(
  importerFileName: string,
  specifier: string
): string | undefined {
  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    return path.posix.join(path.posix.dirname(importerFileName), specifier);
  }
  return specifier.startsWith('/')
    ? path.posix.normalize(specifier.slice(1))
    : undefined;
}

function wrapDynamicImports(
  bundle: SpliceBundle,
  chunks: readonly SpliceChunk[],
  chunkIds: ReadonlyMap<string, string>,
  callee: string
): void {
  const staticGraph = new Map(
    chunks.map((chunk) => [chunk.fileName, chunk.imports ?? []])
  );
  const reachable = new Map<string, ReadonlySet<string>>();
  const getReachable = (start: string): ReadonlySet<string> => {
    const cached = reachable.get(start);
    if (cached) return cached;
    const visited = new Set<string>();
    const stack = [start];
    while (stack.length) {
      const file = stack.pop()!;
      if (visited.has(file)) continue;
      visited.add(file);
      for (const dep of staticGraph.get(file) ?? []) stack.push(dep);
    }
    reachable.set(start, visited);
    return visited;
  };
  const getNewIds = (importer: string, target: string): string[] => {
    const loaded = getReachable(importer);
    const ids = new Set<string>();
    for (const file of getReachable(target)) {
      if (!loaded.has(file) && chunkIds.has(file)) ids.add(chunkIds.get(file)!);
    }
    return [...ids].sort(compareStrings);
  };

  for (const chunk of chunks) {
    if (
      !chunk.dynamicImports?.some(
        (target) => getNewIds(chunk.fileName, target).length > 0
      )
    ) {
      continue;
    }
    const spans: Array<{ start: number; end: number; ids: string[] }> = [];
    traverse(parseChunkAst(chunk.code), {
      CallExpression({ node }) {
        if (node.callee.type !== 'Import') return;
        const firstArg = node.arguments[0];
        const specifier =
          firstArg?.type === 'StringLiteral'
            ? firstArg.value
            : firstArg?.type === 'TemplateLiteral' &&
                firstArg.expressions.length === 0
              ? firstArg.quasis[0]?.value.cooked
              : undefined;
        if (!specifier) return;
        if (node.start == null || node.end == null) return;
        const resolved = resolveChunkImport(chunk.fileName, specifier);
        if (!resolved || !staticGraph.has(resolved)) return;
        const ids = getNewIds(chunk.fileName, resolved);
        if (ids.length) spans.push({ start: node.start, end: node.end, ids });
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
  }
}

const BUNDLE_ORIGIN = 'https://bundle.invalid';

function collectModuleRelativeUrlAssets(
  chunk: SpliceChunk,
  emittedUrlTargets: ReadonlySet<string>,
  base: string,
  out: Set<string>
): void {
  if (!chunk.code.includes('import.meta.url')) return;
  const encodedChunkPath = chunk.fileName
    .replace(/^\/+/, '')
    .split('/')
    .map(encodeURIComponent)
    .join('/');
  const chunkBaseUrl = `${BUNDLE_ORIGIN}/${encodedChunkPath}`;

  traverse(parseChunkAst(chunk.code), {
    NewExpression({ node }) {
      if (node.arguments.length < 2) return;
      const callee = node.callee;
      const isUrl =
        (callee.type === 'Identifier' && callee.name === 'URL') ||
        (callee.type === 'MemberExpression' &&
          !callee.computed &&
          callee.property.type === 'Identifier' &&
          callee.property.name === 'URL' &&
          callee.object.type === 'Identifier' &&
          (callee.object.name === 'globalThis' ||
            callee.object.name === 'self' ||
            callee.object.name === 'window'));
      if (!isUrl) return;

      const second = node.arguments[1];
      if (
        second.type !== 'MemberExpression' ||
        second.computed ||
        second.object.type !== 'MetaProperty' ||
        second.object.meta.name !== 'import' ||
        second.object.property.name !== 'meta' ||
        second.property.type !== 'Identifier' ||
        second.property.name !== 'url'
      ) {
        return;
      }

      const first = node.arguments[0];
      let specifier: string | undefined;
      if (first.type === 'StringLiteral') {
        specifier = first.value;
      } else if (
        first.type === 'TemplateLiteral' &&
        first.expressions.length === 0 &&
        first.quasis.length === 1
      ) {
        specifier = first.quasis[0].value.cooked ?? first.quasis[0].value.raw;
      }
      if (!specifier) return;

      let resolved: URL;
      try {
        resolved = new URL(specifier, chunkBaseUrl);
      } catch {
        return;
      }
      if (resolved.origin !== BUNDLE_ORIGIN) return;

      const candidates = [resolved.pathname.replace(/^\/+/, '')];
      if (base !== '/' && resolved.pathname.startsWith(base)) {
        candidates.push(
          resolved.pathname.slice(base.length).replace(/^\/+/, '')
        );
      }
      for (const candidate of candidates) {
        if (emittedUrlTargets.has(candidate)) {
          out.add(candidate);
          continue;
        }
        try {
          const decoded = decodeURIComponent(candidate);
          if (emittedUrlTargets.has(decoded)) out.add(decoded);
        } catch {
          // Ignore malformed percent-encoding.
        }
      }
    },
  });
}

function findImportCycle(
  chunks: readonly SpliceChunk[],
  files: readonly string[]
): string[] | undefined {
  const graph = new Map(
    chunks.map((chunk) => [chunk.fileName, chunk.imports ?? []])
  );
  const translatedSet = new Set(files);
  const color = new Map<string, number>();
  const pathStack: string[] = [];

  const dfs = (node: string): string[] | undefined => {
    color.set(node, 1);
    pathStack.push(node);
    for (const next of graph.get(node) ?? []) {
      if (!graph.has(next)) continue;
      const state = color.get(next) ?? 0;
      if (state === 1) {
        const idx = pathStack.indexOf(next);
        const cycle = pathStack.slice(idx);
        const startIdx = cycle.findIndex((f) => translatedSet.has(f));
        if (startIdx !== -1) {
          return [
            ...cycle.slice(startIdx),
            ...cycle.slice(0, startIdx),
            cycle[startIdx],
          ];
        }
      } else if (state === 0) {
        const found = dfs(next);
        if (found) return found;
      }
    }
    pathStack.pop();
    color.set(node, 2);
    return undefined;
  };

  for (const start of files) {
    if ((color.get(start) ?? 0) === 0) {
      const found = dfs(start);
      if (found) return found;
    }
  }
  return undefined;
}

function createImportMap(
  chunks: readonly SpliceChunk[],
  localizedUrls: ReadonlyMap<string, string>,
  edge: SpliceEdgeSettings,
  locale: string,
  urlHashes: ReadonlyMap<string, string>
): Record<string, string> {
  const imports = new Map<string, string>();
  const served = (file: string) => localizedUrls.get(file) ?? `/${file}`;
  for (const [file, url] of localizedUrls) imports.set(`/${file}`, url);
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
          : `${edge.chunkPrefix}/${locale}/${hash}/${target}`;
      const url = served(target);
      if (resolved !== url) imports.set(resolved, url);
    }
  }
  return Object.fromEntries(
    [...imports].sort(([a], [b]) => compareStrings(a, b))
  );
}

type HtmlElement = DefaultTreeAdapterMap['element'];
type HtmlParent = DefaultTreeAdapterMap['parentNode'];

function localizeDocument(
  html: string,
  {
    base,
    locale,
    localizedUrls,
    imports,
    bootstrapScript,
    cspNonce,
  }: {
    base: string;
    locale: string;
    localizedUrls: ReadonlyMap<string, string>;
    imports: Record<string, string>;
    bootstrapScript: string;
    cspNonce?: string;
  }
): string {
  const byUrl = new Map<string, string>();
  for (const [file, url] of localizedUrls) {
    byUrl.set(`/${file}`, url);
    byUrl.set(`${base}${file}`, url);
  }
  const edits: Array<{ start: number; end: number; replacement: string }> = [];
  let headInsertAt = -1;
  let firstScriptAt = -1;
  let scriptNonce: string | undefined;
  let htmlLangUpdated = false;

  const doc = parseHtml(html, { sourceCodeLocationInfo: true });
  const getAttr = (el: HtmlElement, name: string) =>
    el.attrs.find((attr) => attr.name === name)?.value;

  const walk = (parent: HtmlParent) => {
    for (const node of parent.childNodes) {
      if (!('tagName' in node)) continue;
      const el = node as HtmlElement;
      const loc = el.sourceCodeLocation;
      const startTag = loc?.startTag;
      if (startTag) {
        if (el.tagName === 'html' && !htmlLangUpdated) {
          htmlLangUpdated = true;
          const langLoc = loc?.attrs?.lang;
          const langAttr = `lang="${escapeHtmlAttr(locale)}"`;
          if (langLoc) {
            edits.push({
              start: langLoc.startOffset,
              end: langLoc.endOffset,
              replacement: langAttr,
            });
          } else {
            const insertPos =
              startTag.endOffset -
              (html[startTag.endOffset - 2] === '/' ? 2 : 1);
            edits.push({
              start: insertPos,
              end: insertPos,
              replacement: ` ${langAttr}`,
            });
          }
        }
        if (el.tagName === 'head' && headInsertAt === -1) {
          headInsertAt = startTag.endOffset;
        }
        if (el.tagName === 'script') {
          if (firstScriptAt === -1) firstScriptAt = startTag.startOffset;
          if (scriptNonce === undefined) scriptNonce = getAttr(el, 'nonce');
          if (getAttr(el, 'type')?.trim().toLowerCase() === 'module') {
            const src = getAttr(el, 'src');
            const srcLoc = loc?.attrs?.src;
            const localized = src ? byUrl.get(src) : undefined;
            if (srcLoc && localized) {
              edits.push({
                start: srcLoc.startOffset,
                end: srcLoc.endOffset,
                replacement: `src="${escapeHtmlAttr(localized)}"`,
              });
            }
          }
        }
        if (
          el.tagName === 'link' &&
          getAttr(el, 'rel')
            ?.toLowerCase()
            .split(/\s+/)
            .includes('modulepreload')
        ) {
          const href = getAttr(el, 'href');
          const hrefLoc = loc?.attrs?.href;
          const localized = href ? byUrl.get(href) : undefined;
          if (hrefLoc && localized) {
            edits.push({
              start: hrefLoc.startOffset,
              end: hrefLoc.endOffset,
              replacement: `href="${escapeHtmlAttr(localized)}"`,
            });
          }
        }
      }
      if ('childNodes' in el && el.childNodes.length) {
        walk(el);
      }
    }
  };
  walk(doc);

  const nonce =
    cspNonce !== undefined
      ? escapeHtmlAttr(cspNonce)
      : scriptNonce?.replace(/"/g, '&quot;');
  const nonceAttr = nonce ? ` nonce="${nonce}"` : '';
  const injected =
    (Object.keys(imports).length
      ? `<script type="importmap"${nonceAttr}>${escapeInlineJson({ imports })}</script>`
      : '') + `<script${nonceAttr}>${bootstrapScript}</script>`;
  const insertAt =
    headInsertAt !== -1
      ? headInsertAt
      : firstScriptAt !== -1
        ? firstScriptAt
        : 0;
  edits.push({ start: insertAt, end: insertAt, replacement: injected });
  edits.sort((a, b) => b.start - a.start || b.end - a.end);
  let result = html;
  for (const edit of edits) {
    result =
      result.slice(0, edit.start) + edit.replacement + result.slice(edit.end);
  }
  return result;
}

export function renderLiveSwitchScript(
  config: LiveSwitchBootstrapConfig
): string {
  const def = escapeInlineJson(config.defaultLocale);
  const init = escapeInlineJson(config.locale);
  const switchPath = escapeInlineJson(config.switchPath);
  const maxBatch = String(config.maxBatch);
  const disabled = `/(?:^|;\\s*)${escapeRegExp(config.enableI18nCookieName)}=false(?:;|$)/`;
  const saved = `/(?:^|;\\s*)${escapeRegExp(config.cookieName)}=([^;]*)/`;
  return (
    `(function(){` +
    `var D=${def},I=${init},W=${switchPath},B=${maxBatch};` +
    `var C=typeof document!=="undefined"?document.cookie:"",E=!${disabled}.test(C),A=I;` +
    `if(!E){var m=${saved}.exec(C);if(m)try{var d=decodeURIComponent(m[1]);if(d)A=d;}catch(e){}if(typeof document!=="undefined"&&document.documentElement)document.documentElement.lang=D;}` +
    `else if(I!==D){window.__gtL=I;}` +
    `var cur=E?A:D,al=I,cl=A,ce=E,cr,rs=0,ca=Object.create(null),rg=Object.create(null),inf=Object.create(null),sb=new Set(),vr=0,sq=0,sl,eo;` +
    `function sy(){for(var id in rg){var ls=rg[id];for(var j=0;j<ls.length;j++)if(ls[j].l!==cur)return;}al=cur;}` +
    `function nt(){vr++;sb.forEach(function(f){f();});}` +
    `function fb(){location.reload();}` +
    `function pt(e,nx,lc){if(!Array.isArray(nx)||nx.length!==e.s.length)return false;for(var i=0;i<nx.length;i++)e.s[i]=nx[i];e.l=lc;return true;}` +
    `function ap(lc,ids){var mp=ca[lc];if(!mp)return false;for(var i=0;i<ids.length;i++){var id=ids[i],ls=rg[id];if(!ls)continue;var nx=mp[id];for(var j=0;j<ls.length;j++){if(ls[j].l===lc)continue;if(!pt(ls[j],nx,lc))return false;}}return true;}` +
    `function fB(lc,bt){return fetch(W+"?locale="+encodeURIComponent(lc)+"&chunks="+bt.map(encodeURIComponent).join(",")).then(function(r){if(!r.ok)throw new Error("switch "+r.status);return r.json().then(function(d){var slt=d&&d.chunks;if(!slt||typeof slt!=="object")throw new Error("switch format");var mp=ca[lc]||(ca[lc]=Object.create(null));for(var i=0;i<bt.length;i++){var id=bt[i],a=slt[id];if(!Array.isArray(a))throw new Error("missing slot "+id);mp[id]=a;}});});}` +
    `function en(lc,ids){var mp=ca[lc],wt=[],ms=[],sn=Object.create(null);for(var i=0;i<ids.length;i++){var id=ids[i];if(sn[id]||(mp&&mp[id]))continue;sn[id]=1;var k=lc+"\\0"+id;if(inf[k])wt.push(inf[k]);else ms.push(id);}if(ms.length){ms.sort();for(var b=0;b<ms.length;b+=B){var slc=ms.slice(b,b+B),p=fB(lc,slc);wt.push(p);for(var j=0;j<slc.length;j++){(function(id,pr){var k=lc+"\\0"+id;inf[k]=pr;pr.then(function(){if(inf[k]===pr)delete inf[k];},function(){if(inf[k]===pr)delete inf[k];});})(slc[j],p);}}}return wt.length?Promise.all(wt).then(function(){}):Promise.resolve();}` +
    `function M(id,ar){var mp=ca[I]||(ca[I]=Object.create(null));if(!mp[id])mp[id]=ar.slice();var e={s:ar,l:I};(rg[id]||(rg[id]=[])).push(e);if(cur!==I){var tg=cur,cd=ca[tg]&&ca[tg][id];if(cd){if(!pt(e,cd,tg))fb();else sy();}else{en(tg,[id]).then(function(){if(cur!==tg||e.l===tg)return;var nx=ca[tg]&&ca[tg][id];if(pt(e,nx,tg)){sy();nt();}else fb();},function(){if(cur===tg)fb();});}}return ar;}` +
    `M.i=function(ld,ids){function syL(m,n){var tg=cur,nd=false;for(var i=0;i<ids.length;i++){var ls=rg[ids[i]];if(ls)for(var j=0;j<ls.length;j++)if(ls[j].l!==tg){nd=true;break;}if(nd)break;}if(!nd)return m;return en(tg,ids).then(function(){if(cur!==tg){if(n<4)return syL(m,n+1);throw new Error("slot switch");}if(!ap(tg,ids)){fb();throw new Error("slot patch");}sy();return m;},function(err){if(cur!==tg&&n<4)return syL(m,n+1);throw err;});}function go(n){if(cur===I)return ld().then(function(m){return syL(m,0);});var tg=cur;return en(tg,ids).then(function(){if(cur===tg)return ld().then(function(m){return syL(m,0);});if(n<4)return go(n+1);throw new Error("slot switch");},function(err){if(cur!==tg&&n<4)return go(n+1);throw err;});}return go(0);};` +
    `function sw(slc,ll,eb,gn,hr){var ms=++sq,ids=[];for(var id in rg){var ls=rg[id];for(var j=0;j<ls.length;j++){if(ls[j].l!==slc){ids.push(id);break;}}}if(!ids.length&&slc===cur&&ll===cl&&eb===ce){al=slc;if(hr&&(gn!==cr||!rs)){cr=gn;rs=1;nt();}return Promise.resolve();}if(sl===undefined)sl=cl;if(eo===undefined&&eb!==ce)eo=ce;cur=slc;A=ll;` +
    `var dn=function(){if(sq!==ms)return;if(ids.length&&!ap(slc,ids)){fb();return;}al=slc;cl=ll;ce=eb;if(hr){cr=gn;rs=1;}sl=ll;if(eo!==undefined||eb!==true)eo=eb;if(typeof document!=="undefined"&&document.documentElement)document.documentElement.lang=eb?ll:D;nt();};` +
    `var ac=true,mp=ca[slc];for(var i=0;i<ids.length;i++){if(!mp||!mp[ids[i]]){ac=false;break;}}if(ac){dn();return Promise.resolve();}return en(slc,ids).then(dn,function(){if(sq===ms)fb();});}` +
    `window.${config.callee}=M;` +
    `window.__gtLive={` +
    `s:function(l){var eb=eo===undefined?ce:eo;return sw(eb?l:D,l,eb,cr,0);},` +
    `e:function(b){var eb=Boolean(b);return sw(eb?A:D,A,eb,cr,0);},` +
    `r:function(s){var eb=s.enableI18n!==false,l=s.locale||A;return sw(eb?l:D,l,eb,s.region,"region"in s);},` +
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

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const escapeHtmlAttr = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
const escapeInlineJson = (value: unknown) =>
  JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/[\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`);

const isChunk = (file: { type: string }): file is SpliceChunk =>
  file.type === 'chunk' &&
  typeof (file as SpliceChunk).code === 'string' &&
  JS_FILE.test((file as SpliceChunk).fileName);

const hashContent = (content: string) =>
  createHash('sha256').update(content).digest('base64url').slice(0, 12);
