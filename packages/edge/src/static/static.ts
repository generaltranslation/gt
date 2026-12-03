import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_HEADERS_PREFIX,
  IMMUTABLE_CACHE_CONTROL,
} from '../core/constants.js';
import { stripSlashes, stripTrailingSlashes } from '../core/slashes.js';
import { getLocaleHash } from '../core/routing.js';
import {
  HeaderCursor,
  normalizeHeaderReplacement,
  spliceChunkBytes,
} from '../core/splice.js';
import type {
  GTChunkEntry,
  GTSpliceManifest,
  GTSpliceManifestInput,
} from '../core/types.js';
import { defineManifest } from '../manifest/manifest.js';

type ManifestSourceOptions = {
  /** Build output directory that manifest paths are relative to. */
  distDir: string;
  /** The manifest itself; read from `manifestPath` when omitted. */
  manifest?: GTSpliceManifest | GTSpliceManifestInput;
  /** Manifest location inside `distDir`; defaults to `/_gt-headers/manifest.json`. */
  manifestPath?: string;
  maxHeaderBytes?: number;
};

export type MaterializeStaticWarning = {
  code: 'mixed-locale-hashes';
  locale: string;
  message: string;
};

export type MaterializeStaticOptions = ManifestSourceOptions & {
  /** Copy each non-default locale's document out of `headersPrefix` to `/<locale>/…`. */
  copyDocuments?: boolean;
  /** Whether a copied document replaces a page already at its path, such as one a framework prerendered. Defaults to true. */
  overwriteDocuments?: boolean;
  writeHeadersFile?: boolean;
  deleteHeadersDir?: boolean;
  /** Receives build warnings; defaults to `console.warn`. */
  onWarning?: (warning: MaterializeStaticWarning) => void;
};

export type MaterializeStaticResult = {
  manifest: GTSpliceManifest;
  /** Written localized chunk paths, relative to `distDir`. */
  chunks: string[];
  /** Source maps copied next to localized chunks, relative to `distDir`. */
  sourceMaps: string[];
  /** Copied passthrough chunk paths, relative to `distDir`. */
  passthroughChunks: string[];
  /** Written live-switch slot files, relative to `distDir`. */
  slots: string[];
  /** Written localized documents, relative to `distDir`. */
  documents: string[];
  headersFile: string | null;
  deletedHeadersDir: boolean;
};

export type VerifyBuildIssue = {
  code:
    | 'invalid-manifest'
    | 'missing-chunk'
    | 'missing-header'
    | 'malformed-header'
    | 'live-id-mismatch'
    | 'missing-header-file'
    | 'invalid-header-file'
    | 'slot-count-mismatch'
    | 'missing-document';
  /** File the issue is about, relative to `distDir`. */
  path: string;
  message: string;
  chunk?: string;
  locale?: string;
};

export type VerifyBuildOutputOptions = ManifestSourceOptions & {
  throwOnError?: boolean;
};

export type VerifyBuildOutputResult = {
  ok: boolean;
  manifest: GTSpliceManifest | null;
  issues: VerifyBuildIssue[];
};

const HEADERS_BLOCK_START = '# gt-edge:start';
const HEADERS_BLOCK_END = '# gt-edge:end';

const decoder = new TextDecoder();

function resolveInside(distDir: string, assetPath: string): string {
  const root = path.resolve(distDir);
  const resolved = path.resolve(root, `.${path.posix.join('/', assetPath)}`);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error(
      `gt-edge (static): \`${assetPath}\` resolves outside the build directory \`${distDir}\`.`
    );
  }
  return resolved;
}

function joinUrlPath(...segments: string[]): string {
  return `/${segments.map(stripSlashes).filter(Boolean).join('/')}`;
}

function manifestLocation(options: ManifestSourceOptions): string {
  return options.manifestPath ?? `${DEFAULT_HEADERS_PREFIX}/manifest.json`;
}

async function loadManifest(
  options: ManifestSourceOptions
): Promise<GTSpliceManifest> {
  if (options.manifest) return defineManifest(options.manifest);
  const location = manifestLocation(options);
  const text = await readFile(resolveInside(options.distDir, location), 'utf8');
  return defineManifest(JSON.parse(text) as GTSpliceManifestInput);
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    const issues = (error as { issues?: unknown }).issues;
    if (Array.isArray(issues) && issues.length > 0) {
      return issues
        .map((issue: { path?: string; message?: string }) =>
          issue.path ? `${issue.path}: ${issue.message}` : String(issue.message)
        )
        .join('; ');
    }
    return error.message;
  }
  return String(error);
}

async function readOptionalBytes(file: string): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await readFile(file));
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') return null;
    throw error;
  }
}

const ABSOLUTE_URL_PATTERN = /^[A-Za-z][A-Za-z0-9+.-]*:/;

type RelativeTarget = { up: number; segments: string[] };

function directorySegments(mapPath: string): string[] {
  return mapPath.split('/').slice(0, -1).filter(Boolean);
}

function resolveRelative(
  base: readonly string[],
  reference: string
): RelativeTarget {
  const segments = [...base];
  let up = 0;
  for (const segment of reference.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment !== '..') segments.push(segment);
    else if (segments.length > 0) segments.pop();
    else up++;
  }
  return { up, segments };
}

function relativeFrom(from: readonly string[], target: RelativeTarget): string {
  let shared = 0;
  if (target.up === 0) {
    while (
      shared < from.length &&
      shared < target.segments.length &&
      from[shared] === target.segments[shared]
    ) {
      shared++;
    }
  }
  return [
    ...Array<string>(from.length - shared + target.up).fill('..'),
    ...target.segments.slice(shared),
  ].join('/');
}

/** Rewrites a relative URL in the map at `fromMap` so it resolves to the same target from `toMap`, keeping its spelling and any `..` above the site root. */
function rebaseRelativeUrl(
  reference: string,
  fromMap: string,
  toMap: string
): string {
  if (
    reference === '' ||
    reference.startsWith('/') ||
    ABSOLUTE_URL_PATTERN.test(reference)
  ) {
    return reference;
  }
  const query = reference.indexOf('?');
  const hash = reference.indexOf('#');
  const suffixStart =
    query === -1 ? hash : hash === -1 ? query : Math.min(query, hash);
  const pathPart =
    suffixStart === -1 ? reference : reference.slice(0, suffixStart);
  const suffix = suffixStart === -1 ? '' : reference.slice(suffixStart);
  const target = resolveRelative(
    directorySegments(fromMap),
    pathPart === '' ? path.posix.basename(fromMap) : pathPart
  );
  const relative = relativeFrom(directorySegments(toMap), target);
  const trailingSlash = pathPart.endsWith('/') ? '/' : '';
  return `${relative || '.'}${trailingSlash}${suffix}`;
}

function rebaseSourceMapObject(
  map: unknown,
  fromMap: string,
  toMap: string
): boolean {
  if (typeof map !== 'object' || map === null) return false;
  const record = map as Record<string, unknown>;
  let changed = false;
  if (Array.isArray(record.sections)) {
    for (const section of record.sections as unknown[]) {
      if (
        typeof section === 'object' &&
        section !== null &&
        rebaseSourceMapObject(
          (section as { map?: unknown }).map,
          fromMap,
          toMap
        )
      ) {
        changed = true;
      }
    }
  }
  if (typeof record.sourceRoot === 'string' && record.sourceRoot !== '') {
    const sourceRoot = rebaseRelativeUrl(record.sourceRoot, fromMap, toMap);
    if (sourceRoot !== record.sourceRoot) {
      record.sourceRoot = sourceRoot;
      changed = true;
    }
    return changed;
  }
  if (Array.isArray(record.sources)) {
    record.sources = (record.sources as unknown[]).map((source) => {
      if (typeof source !== 'string') return source;
      const rebased = rebaseRelativeUrl(source, fromMap, toMap);
      if (rebased !== source) changed = true;
      return rebased;
    });
  }
  return changed;
}

/** Returns the source map at `fromMap` with relative source URLs rebased for `toMap`; unparsable maps are copied as is. */
function rebaseSourceMap(
  bytes: Uint8Array,
  fromMap: string,
  toMap: string
): Uint8Array {
  let map: unknown;
  try {
    map = JSON.parse(decoder.decode(bytes));
  } catch {
    return bytes;
  }
  return rebaseSourceMapObject(map, fromMap, toMap)
    ? new TextEncoder().encode(JSON.stringify(map))
    : bytes;
}

async function readOptionalText(file: string): Promise<string | null> {
  const bytes = await readOptionalBytes(file);
  return bytes === null ? null : decoder.decode(bytes);
}

function liveWrapper(
  manifest: GTSpliceManifest,
  chunk: GTChunkEntry,
  locale: string
): { prefix: string; suffix: string } | undefined {
  if (!manifest.liveSwitch || chunk.id === undefined) return undefined;
  return {
    prefix: `${manifest.liveSwitch.callee}(${JSON.stringify(chunk.id)},${JSON.stringify(locale)},`,
    suffix: ')',
  };
}

/** Whether a page is at `target`, or for `/<page>/index.html` at `/<page>.html`, as Astro's `build.format: 'file'` writes it. */
function hasPage(distDir: string, target: string, output: string): boolean {
  if (existsSync(output)) return true;
  const indexSuffix = '/index.html';
  return (
    target.endsWith(indexSuffix) &&
    existsSync(
      resolveInside(distDir, `${target.slice(0, -indexSuffix.length)}.html`)
    )
  );
}

function localizedDocumentPath(
  manifest: GTSpliceManifest,
  locale: string,
  documentPath: string
): string | null {
  const headersRoot = `${stripTrailingSlashes(manifest.headersPrefix)}/`;
  if (!documentPath.startsWith(headersRoot)) return null;
  let rest = documentPath.slice(headersRoot.length);
  if (rest.startsWith(`${locale}/`)) rest = rest.slice(locale.length + 1);
  return joinUrlPath(locale, rest);
}

export function formatStaticHeadersFile(manifest: GTSpliceManifest): string {
  const chunkRule = (pattern: string): string[] => [
    pattern,
    `  Cache-Control: ${IMMUTABLE_CACHE_CONTROL}`,
    '  X-Content-Type-Options: nosniff',
  ];
  const lines: string[] = [HEADERS_BLOCK_START];
  const live = manifest.liveSwitch;
  const chunkPrefix = stripTrailingSlashes(manifest.chunkPrefix);
  if (live && live.slotsPrefix.startsWith(`${chunkPrefix}/`)) {
    for (const locale of manifest.locales) {
      if (locale === manifest.defaultLocale) continue;
      lines.push(...chunkRule(`${chunkPrefix}/${locale}/*`));
    }
  } else {
    lines.push(...chunkRule(`${chunkPrefix}/*`));
  }
  if (live) {
    lines.push(
      `${stripTrailingSlashes(live.slotsPrefix)}/*`,
      `  Cache-Control: ${live.slotsCacheControl}`,
      '  X-Content-Type-Options: nosniff'
    );
  }
  lines.push(HEADERS_BLOCK_END);
  return `${lines.join('\n')}\n`;
}

function mergeHeadersFile(existing: string | null, block: string): string {
  if (existing === null || existing.trim() === '') return block;
  const start = existing.indexOf(HEADERS_BLOCK_START);
  const end = existing.indexOf(HEADERS_BLOCK_END);
  if (start !== -1 && end > start) {
    let after = end + HEADERS_BLOCK_END.length;
    if (existing[after] === '\n') after++;
    return existing.slice(0, start) + block + existing.slice(after);
  }
  const separator = existing.endsWith('\n') ? '\n' : '\n\n';
  return existing + separator + block;
}

/**
 * A static host has no stale-hash redirect, so a relative import between two
 * localized chunks only resolves when both share the locale's hash directory.
 */
function warnAboutMixedLocaleHashes(
  manifest: GTSpliceManifest,
  onWarning: (warning: MaterializeStaticWarning) => void
): void {
  const hashes = new Map<string, Set<string>>();
  for (const chunk of Object.values(manifest.chunks)) {
    for (const [locale, entry] of Object.entries(chunk.locales)) {
      if (locale === manifest.defaultLocale) continue;
      const seen = hashes.get(locale) ?? new Set<string>();
      seen.add(entry.hash);
      hashes.set(locale, seen);
    }
  }
  for (const [locale, seen] of hashes) {
    if (seen.size < 2) continue;
    onWarning({
      code: 'mixed-locale-hashes',
      locale,
      message: `gt-edge (static): the \`${locale}\` chunks use ${seen.size} different hashes, so relative imports between them resolve into another hash directory and 404 on a static host. Emit one uniform hash per locale for static builds whose chunks import each other.`,
    });
  }
}

async function writeOutput(file: string, contents: Uint8Array | string) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, contents);
}

export async function materializeStatic(
  options: MaterializeStaticOptions
): Promise<MaterializeStaticResult> {
  const { distDir } = options;
  const manifest = await loadManifest(options);
  const result: MaterializeStaticResult = {
    manifest,
    chunks: [],
    sourceMaps: [],
    passthroughChunks: [],
    slots: [],
    documents: [],
    headersFile: null,
    deletedHeadersDir: false,
  };
  const spliceOptions = {
    headerDeclaration: manifest.headerDeclaration,
    headerLocation: manifest.headerLocation,
    maxHeaderBytes: options.maxHeaderBytes,
    onError: 'throw' as const,
  };
  const writtenSlots = new Set<string>();
  warnAboutMixedLocaleHashes(
    manifest,
    options.onWarning ?? ((warning) => console.warn(warning.message))
  );

  for (const [file, chunk] of Object.entries(manifest.chunks)) {
    const source = new Uint8Array(await readFile(resolveInside(distDir, file)));
    const sourceMap = await readOptionalBytes(
      resolveInside(distDir, `${file}.map`)
    );
    for (const [locale, entry] of Object.entries(chunk.locales)) {
      const headerJson = await readFile(
        resolveInside(distDir, entry.headerFile),
        'utf8'
      );
      if (manifest.liveSwitch && chunk.id !== undefined) {
        const slotPath = joinUrlPath(
          manifest.liveSwitch.slotsPrefix,
          locale,
          `${chunk.id}.json`
        );
        if (!writtenSlots.has(slotPath)) {
          writtenSlots.add(slotPath);
          await writeOutput(
            resolveInside(distDir, slotPath),
            normalizeHeaderReplacement(headerJson)
          );
          result.slots.push(slotPath);
        }
      }
      if (locale === manifest.defaultLocale) continue;
      const target = joinUrlPath(
        manifest.chunkPrefix,
        locale,
        entry.hash,
        file
      );
      const { bytes } = spliceChunkBytes(source, headerJson, {
        ...spliceOptions,
        wrapper: liveWrapper(manifest, chunk, locale),
      });
      await writeOutput(resolveInside(distDir, target), bytes);
      result.chunks.push(target);
      if (sourceMap !== null) {
        await writeOutput(
          resolveInside(distDir, `${target}.map`),
          rebaseSourceMap(sourceMap, `${file}.map`, `${target}.map`)
        );
        result.sourceMaps.push(`${target}.map`);
      }
    }
  }

  for (const file of manifest.passthroughChunks) {
    const source = await readFile(resolveInside(distDir, file));
    const sourceMap = await readOptionalBytes(
      resolveInside(distDir, `${file}.map`)
    );
    for (const locale of manifest.locales) {
      const hash = getLocaleHash(manifest, locale);
      if (locale === manifest.defaultLocale || hash === undefined) continue;
      const target = joinUrlPath(manifest.chunkPrefix, locale, hash, file);
      await writeOutput(resolveInside(distDir, target), source);
      result.passthroughChunks.push(target);
      if (sourceMap !== null) {
        await writeOutput(
          resolveInside(distDir, `${target}.map`),
          rebaseSourceMap(sourceMap, `${file}.map`, `${target}.map`)
        );
        result.sourceMaps.push(`${target}.map`);
      }
    }
  }

  if (options.copyDocuments !== false) {
    for (const [locale, documentPath] of Object.entries(manifest.documents)) {
      if (locale === manifest.defaultLocale) continue;
      const target = localizedDocumentPath(manifest, locale, documentPath);
      if (target === null) continue;
      const output = resolveInside(distDir, target);
      if (
        options.overwriteDocuments === false &&
        hasPage(distDir, target, output)
      ) {
        continue;
      }
      const contents = await readFile(resolveInside(distDir, documentPath));
      await writeOutput(output, contents);
      result.documents.push(target);
    }
  }

  if (options.writeHeadersFile !== false) {
    const headersFile = resolveInside(distDir, '/_headers');
    const existing = await readOptionalText(headersFile);
    await writeFile(
      headersFile,
      mergeHeadersFile(existing, formatStaticHeadersFile(manifest))
    );
    result.headersFile = '/_headers';
  }

  if (options.deleteHeadersDir !== false) {
    const headersDir = resolveInside(distDir, manifest.headersPrefix);
    if (headersDir !== path.resolve(distDir)) {
      await rm(headersDir, { recursive: true, force: true });
      result.deletedHeadersDir = true;
    }
  }

  return result;
}

type ParsedHeader = {
  slots: unknown[];
  id?: string;
  locale?: string;
};

function parseHeaderValue(
  value: string,
  callee: string | undefined
): ParsedHeader | null {
  try {
    if (value.startsWith('[')) {
      const slots: unknown = JSON.parse(value);
      return Array.isArray(slots) ? { slots } : null;
    }
    if (callee !== undefined && value.startsWith(`${callee}(`)) {
      if (!value.endsWith(')')) return null;
      const args: unknown = JSON.parse(
        `[${value.slice(callee.length + 1, -1)}]`
      );
      if (
        !Array.isArray(args) ||
        args.length !== 3 ||
        typeof args[0] !== 'string' ||
        typeof args[1] !== 'string' ||
        !Array.isArray(args[2])
      ) {
        return null;
      }
      return { id: args[0], locale: args[1], slots: args[2] };
    }
  } catch {
    return null;
  }
  return null;
}

function findHeaderValue(
  bytes: Uint8Array,
  manifest: GTSpliceManifest,
  maxHeaderBytes: number | undefined
): { ok: true; value: string } | { ok: false; message: string } {
  const cursor = new HeaderCursor({
    headerDeclaration: manifest.headerDeclaration,
    headerLocation: manifest.headerLocation,
    maxHeaderBytes,
  });
  let step = cursor.push(bytes);
  if (step.state !== 'found' && step.state !== 'failed') step = cursor.end();
  if (step.state === 'failed')
    return { ok: false, message: step.error.message };
  if (step.state !== 'found') {
    return { ok: false, message: 'The header could not be located.' };
  }
  return {
    ok: true,
    value: decoder.decode(bytes.subarray(step.valueStart, step.valueEnd)),
  };
}

export async function verifyBuildOutput(
  options: VerifyBuildOutputOptions
): Promise<VerifyBuildOutputResult> {
  const { distDir } = options;
  const issues: VerifyBuildIssue[] = [];
  let manifest: GTSpliceManifest | null = null;
  try {
    manifest = await loadManifest(options);
  } catch (error) {
    issues.push({
      code: 'invalid-manifest',
      path: options.manifest ? '(manifest)' : manifestLocation(options),
      message: `The manifest is missing or invalid: ${describeError(error)}`,
    });
  }

  if (manifest) {
    const callee = manifest.liveSwitch?.callee;
    for (const [file, chunk] of Object.entries(manifest.chunks)) {
      const bytes = await readOptionalBytes(resolveInside(distDir, file));
      if (bytes === null) {
        issues.push({
          code: 'missing-chunk',
          path: file,
          chunk: file,
          message: 'The chunk is listed in the manifest but missing on disk.',
        });
        continue;
      }
      const header = findHeaderValue(bytes, manifest, options.maxHeaderBytes);
      if (!header.ok) {
        issues.push({
          code: 'missing-header',
          path: file,
          chunk: file,
          message: header.message,
        });
        continue;
      }
      const parsed = parseHeaderValue(header.value, callee);
      if (!parsed) {
        issues.push({
          code: 'malformed-header',
          path: file,
          chunk: file,
          message: callee
            ? `The header value is neither a JSON array nor a \`${callee}(…)\` call.`
            : 'The header value is not a single-line JSON array.',
        });
        continue;
      }
      const expectedSlots = parsed.slots.length;
      if (manifest.liveSwitch) {
        if (parsed.id === undefined) {
          issues.push({
            code: 'live-id-mismatch',
            path: file,
            chunk: file,
            message: `Live switching is on, but the header is not a \`${callee}(…)\` call.`,
          });
        } else if (chunk.id !== undefined && parsed.id !== chunk.id) {
          issues.push({
            code: 'live-id-mismatch',
            path: file,
            chunk: file,
            message: `The header carries id \`${parsed.id}\`, but the manifest expects \`${chunk.id}\`.`,
          });
        }
        if (
          parsed.locale !== undefined &&
          parsed.locale !== manifest.defaultLocale
        ) {
          issues.push({
            code: 'live-id-mismatch',
            path: file,
            chunk: file,
            message: `The header is baked in \`${parsed.locale}\`, but the default locale is \`${manifest.defaultLocale}\`.`,
          });
        }
      }
      if (chunk.slots !== undefined && chunk.slots !== expectedSlots) {
        issues.push({
          code: 'slot-count-mismatch',
          path: file,
          chunk: file,
          message: `The chunk header has ${expectedSlots} slots, but the manifest expects ${chunk.slots}.`,
        });
      }

      for (const [locale, entry] of Object.entries(chunk.locales)) {
        const text = await readOptionalText(
          resolveInside(distDir, entry.headerFile)
        );
        if (text === null) {
          issues.push({
            code: 'missing-header-file',
            path: entry.headerFile,
            chunk: file,
            locale,
            message:
              'The header file is listed in the manifest but missing on disk.',
          });
          continue;
        }
        let slots: unknown[];
        try {
          slots = JSON.parse(normalizeHeaderReplacement(text)) as unknown[];
        } catch (error) {
          issues.push({
            code: 'invalid-header-file',
            path: entry.headerFile,
            chunk: file,
            locale,
            message: `The header file is not a single-line JSON array: ${describeError(error)}`,
          });
          continue;
        }
        if (slots.length !== expectedSlots) {
          issues.push({
            code: 'slot-count-mismatch',
            path: entry.headerFile,
            chunk: file,
            locale,
            message: `The header file has ${slots.length} slots, but the chunk has ${expectedSlots}.`,
          });
        }
      }
    }

    for (const file of manifest.passthroughChunks) {
      if (!existsSync(resolveInside(distDir, file))) {
        issues.push({
          code: 'missing-chunk',
          path: file,
          chunk: file,
          message:
            'The passthrough chunk is listed in the manifest but missing on disk.',
        });
      }
    }

    for (const [locale, documentPath] of Object.entries(manifest.documents)) {
      if (!existsSync(resolveInside(distDir, documentPath))) {
        issues.push({
          code: 'missing-document',
          path: documentPath,
          locale,
          message:
            'The document is listed in the manifest but missing on disk.',
        });
      }
    }
  }

  const ok = issues.length === 0;
  if (!ok && options.throwOnError) {
    throw new Error(
      `gt-edge (static): the build output failed verification with ${issues.length} issue${issues.length === 1 ? '' : 's'}:\n${issues
        .map((issue) => `  - ${issue.path}: ${issue.message}`)
        .join('\n')}`
    );
  }
  return { ok, manifest, issues };
}
