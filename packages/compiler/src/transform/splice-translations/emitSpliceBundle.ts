import { createHash } from 'node:crypto';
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
} from '../chunk-translations/chunkSourceMap';
import { loadTranslationFiles } from '../chunk-translations/loadTranslationFiles';
import {
  hydrateSpliceDefaults,
  type SpliceTranslationsState,
} from './resolveSpliceConfig';
import {
  compareStrings,
  formatSpliceHeader,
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
  const chunks = Object.values(bundle).filter(isChunk);
  const translated = new Map<string, readonly string[]>();
  const bodyHashes = new Map<string, string>();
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
    const header = formatSpliceHeader(state, slotHashes);
    const body = chunk.code.startsWith(header)
      ? chunk.code.slice(header.length)
      : chunk.code;
    bodyHashes.set(chunk.fileName, hashContent(body));
    writeHeader(bundle, chunk, header);
  }
  const files = [...translated.keys()].sort(compareStrings);
  const cycle = findImportCycle(chunks, files);
  if (cycle) throw new Error(createImportCycleError(cycle));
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
  for (const file of files) chunkEntries[`/${file}`] = { locales: {} };
  // The hash in the URL of each translated chunk, by locale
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
            headers
              .map(
                ({ file, chunkHash, json }) => `/${file}\n${chunkHash}\n${json}`
              )
              .join('\n')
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
    urlHashes.set(locale, hashes);
  }

  const allLocales = [state.defaultLocale, ...state.targetLocales];
  const documents: Record<string, string> = {};
  const html = state.documents === 'spa' ? findDocument(bundle) : undefined;
  if (html) {
    const source =
      typeof html.source === 'string'
        ? html.source
        : new TextDecoder().decode(html.source);
    // gt-edge reads the enable-i18n cookie itself, so only static documents navigate between locales
    const makeBootstrap = (locale: string): SpliceBootstrapConfig | undefined =>
      state.emit === 'static'
        ? {
            locale,
            defaultLocale: state.defaultLocale,
            cookieName: state.cookieName,
            enableI18nCookieName: state.enableI18nCookieName,
          }
        : undefined;
    html.source = localizeDocument(source, {
      base,
      localizedUrls: new Map(),
      imports: {},
      spliceBootstrap: makeBootstrap(state.defaultLocale),
      cspNonce,
    });
    documents[state.defaultLocale] = `/${html.fileName}`;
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
        spliceBootstrap: makeBootstrap(locale),
        cspNonce,
      });
      const fileName = `${headersDir}/${locale}/${html.fileName}`;
      context.emitFile({ type: 'asset', fileName, source: localized });
      documents[locale] = `/${fileName}`;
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
    documents,
    liveSwitch: null,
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

/** Writes `header` before a chunk's code, and moves its source map down a line. */
function writeHeader(bundle: SpliceBundle, chunk: SpliceChunk, header: string) {
  if (chunk.code.startsWith(header)) return;
  const code = chunk.code;
  chunk.code = header + code;
  moveChunkMap(bundle, chunk, code, [{ start: 0, end: 0, content: header }]);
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
    spliceBootstrap,
    cspNonce,
  }: {
    base: string;
    localizedUrls: ReadonlyMap<string, string>;
    imports: Record<string, string>;
    spliceBootstrap?: SpliceBootstrapConfig;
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
  if (spliceBootstrap) {
    injected += `<script${nonceAttr}>${renderSpliceBootstrapScript(spliceBootstrap)}</script>`;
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

function stripLeadingSlash(value: string): string {
  let start = 0;
  while (start < value.length && value.charCodeAt(start) === 47) start++;
  return value.slice(start);
}

function hashContent(content: string): string {
  return createHash('sha256')
    .update(content)
    .digest('base64url')
    .slice(0, CONTENT_HASH_LENGTH);
}
