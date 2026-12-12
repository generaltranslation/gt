import path from 'node:path';
import chalk from 'chalk';
import type { Updates } from 'generaltranslation';
import { logger } from '../../console/logger.js';
import {
  EXTRACTION_CACHE_KEY,
  readLockSection,
  readLockfile,
  writeLockSection,
} from '../../fs/config/downloadedVersions.js';
import { gtJsonVersionId } from '../../formats/files/gtJsonVersionId.js';
import { loadJSON } from '../../fs/loadJSON.js';
import { PACKAGE_VERSION } from '../../generated/version.js';
import { mayHaveTranslationEntryPoints } from '../../react/jsx/utils/getPathsAndAliases.js';
import type { ScanContext, ScanResult } from '../../react/parse/scanFiles.js';
import type { Settings, TranslateFlags } from '../../types/index.js';
import {
  GT_LIBRARIES_UPSTREAM,
  type GTLibrary,
} from '../../types/libraries.js';
import type {
  ParsingConfigOptions,
  ResolvedGTParsingFlags,
} from '../../types/parsing.js';
import { createClients } from '../../utils/api.js';
import { hashText } from '../../utils/hash.js';
import { TEMPLATE_FILE_ID } from '../../utils/constants.js';
import { calculateHashes, hashUpdate } from '../postProcess.js';
import type { ImportSpecifiers } from './importSpecifiers.js';
import {
  FileSet,
  ImportGraph,
  SourceFiles,
  computeFingerprint,
  configsKey,
  fromLockPath,
  fromPortablePath,
  globalDeclarationsKey,
  isObject,
  readProjectInputs,
  toLockPath,
  toPortablePath,
} from './cacheInputs.js';

const CACHE_VERSION = 2;

type DataFormat = Updates[number]['dataFormat'];
const DATA_FORMATS: DataFormat[] = [
  'JSX',
  'MESSAGE_TREE',
  'ICU',
  'STRING',
  'I18NEXT',
];

/** An update a file's scan gave: its hash, or the hash and what the hash does not determine. */
type CachedEntry =
  | string
  | {
      hash: string;
      /** When not the file's `format`. */
      format?: DataFormat;
      /** The derive group of the file the update belongs to. */
      group?: number;
      /** When not the scanned file's own path, with forward slashes; null when the update had none. */
      filePaths?: string[] | null;
      metadata?: Record<string, unknown>;
    };

type FileRecord = {
  hash: string;
  /** The project files the file imports, as lockfile paths. */
  imports?: string[];
  /** Present on a file whose scan is cached: the updates it gave, in order. */
  entries?: CachedEntry[];
  /** The most common data format of `entries`. */
  format?: DataFormat;
  /** Of the sources of `entries`, which a hash does not wholly determine. */
  sources?: string;
  /** Present on a file whose scan read other files: the files it depends on, with their hashes and the configs. */
  closure?: string;
  /** When the scan read no types: the other files it read or resolved an import to, as lockfile paths. */
  reads?: string[];
  /** Present when the scan read types, which any file declaring global types can change. */
  types?: true;
  warnings?: string[];
  /** The directory and colors the warnings were written with. */
  warningsFor?: string;
  /** A message skipped with a warning here is an error in `gt validate`. */
  warningsFromTranslate?: true;
};

export type ExtractionCacheSection = {
  version: number;
  fingerprint: string;
  /** Of the files an import could resolve to when the writing run started. */
  fileSet?: string;
  /** Of the files that can declare types for every file, when a file read types. */
  globals?: string;
  /** The version of the source GTJSON file the writing run gave. */
  sourceVersionId?: string;
  /** By lockfile path. */
  files: Record<string, FileRecord>;
};

/** Reads the source GTJSON file the project serves: at a version, or the branch head. */
export type SourceContentLoader = (
  versionId: string | undefined
) => Promise<Record<string, unknown> | undefined>;

export type ExtractionCacheOptions = {
  /** Whether the run may save what it extracted. */
  write: boolean;
  /** Where the content of cached entries comes from, when the command needs it. */
  loadSourceContent?: SourceContentLoader;
  /**
   * The source locale's translation file that `gt generate` writes, which
   * gives the content of cached entries in place of `loadSourceContent`. An
   * entry whose content there does not give its hash is scanned again.
   */
  translationFile?: string;
  /** The config's `requiresReview`, which the source version id depends on. */
  requiresReview?: boolean;
};

/**
 * The extraction cache options of a command, or undefined unless the command
 * runs with `--experimental-extraction-cache`. A command that needs content
 * reads it from `translationFile` when given, and otherwise from the API.
 */
export function resolveExtractionCacheOptions(
  options: Pick<TranslateFlags, 'experimentalExtractionCache' | 'dryRun'> & {
    check?: boolean;
  },
  settings: Settings,
  needsContent: boolean,
  translationFile?: string
): ExtractionCacheOptions | undefined {
  // A dry run calls no API and writes nothing, so a command that needs content from the API gains nothing from the cache.
  if (
    !options.experimentalExtractionCache ||
    (needsContent && !translationFile && options.dryRun)
  ) {
    return undefined;
  }
  return {
    write: !options.dryRun && !options.check,
    requiresReview: settings.requiresReview,
    ...(needsContent &&
      (translationFile
        ? { translationFile }
        : { loadSourceContent: createSourceContentLoader(settings) })),
  };
}

function createSourceContentLoader(
  settings: Settings
): SourceContentLoader | undefined {
  if (!settings.apiKey && !settings.userTokenProvider) return undefined;
  const { project } = createClients(settings);
  if (!project) return undefined;
  return async (versionId) => {
    const branchId = readLockfile(settings).data.branchId;
    const response = await project.getFileContent(TEMPLATE_FILE_ID, {
      ...(branchId && { branchId }),
      ...(versionId && { versionId }),
    });
    if (typeof response.data !== 'string') return undefined;
    const content: unknown = JSON.parse(response.data);
    return content && typeof content === 'object' && !Array.isArray(content)
      ? (content as Record<string, unknown>)
      : undefined;
  };
}

/**
 * Keeps, in gt-lock.json, what extraction gave each source file, keyed by
 * the hashes of the file and of the files it imports, so that a run scans
 * only the files that changed. The lock holds entry hashes; their content is
 * the project's source GTJSON file, or for `gt generate` the translation file
 * it wrote, and a file whose entries it lacks is scanned.
 */
export class ExtractionCache {
  private readonly files = new SourceFiles();
  private readonly graph: ImportGraph;
  private readonly fingerprint: string;
  /** What only files that read other files depend on, read before any scan of this run. */
  private projectInputs: ProjectState | null | undefined;
  private fileSetState: FileSet | null | undefined;
  private globals: string | undefined;
  private readonly previousGlobals: string | undefined;
  private readonly previousFileSet: string | undefined;
  private sameFilesValue: boolean | undefined;
  private previousImportsKey: string | undefined;
  private readonly previous: Record<string, FileRecord>;
  private readonly previousVersionId: string | undefined;
  private readonly next = new Map<string, FileRecord>();
  /** The hashes of the text the scans of this run read, by absolute path. */
  private readonly readHashes = new Map<string, Set<string>>();
  /** By file: the specifiers the scans resolved from it. */
  private readonly resolutions = new Map<string, Set<string>>();
  /** By file: the files TypeScript resolved its imports to. */
  private readonly typeImports = new Map<string, Set<string>>();
  /** By file: the specifiers named in the files this run scanned. */
  private readonly specifiers = new Map<string, ImportSpecifiers>();
  private readonly warningsFor = hashText(
    JSON.stringify([process.cwd(), chalk.level])
  );
  private content: Promise<Record<string, unknown> | undefined> | undefined;

  private constructor(
    private readonly options: ExtractionCacheOptions,
    private readonly validate: boolean,
    settings: unknown,
    parsingOptions: ParsingConfigOptions
  ) {
    this.graph = new ImportGraph(parsingOptions, this.files);
    this.fingerprint = computeFingerprint(settings);
    const section = readLockSection(EXTRACTION_CACHE_KEY) as
      | Partial<ExtractionCacheSection>
      | undefined;
    const usable =
      section?.version === CACHE_VERSION &&
      section.fingerprint === this.fingerprint &&
      isObject(section.files);
    // A user can edit gt-lock.json, so a record of another shape reads as none.
    this.previous = usable
      ? Object.fromEntries(
          Object.entries(section.files!).filter(([, record]) =>
            isFileRecord(record)
          )
        )
      : {};
    this.previousVersionId =
      usable && typeof section.sourceVersionId === 'string'
        ? section.sourceVersionId
        : undefined;
    this.previousGlobals =
      usable && typeof section.globals === 'string'
        ? section.globals
        : undefined;
    this.previousFileSet =
      usable && typeof section.fileSet === 'string'
        ? section.fileSet
        : undefined;
  }

  /**
   * Reads the configs, once and only when a file reads other files.
   * Undefined when they cannot be read, which leaves those files uncached.
   */
  private project(): ProjectState | undefined {
    // A failed read stays failed for the run: a later one would see files added after the scan.
    if (this.projectInputs === undefined) {
      this.projectInputs =
        attempt((): ProjectState => {
          const project = readProjectInputs(this.files);
          return {
            configs: configsKey(project.configs, this.files),
            roots: project.roots,
            repository: project.repository,
            allowJs: project.allowJs,
          };
        }) ?? null;
    }
    return this.projectInputs ?? undefined;
  }

  /**
   * The file set as found before this run's scans, which globbing makes
   * slow: read on a first run or when the previous run saved a file that
   * depends on it. A file found to read other files without it is saved
   * without the file set, so the next run scans it again and reads it.
   */
  private fileSet(): FileSet | undefined {
    if (this.fileSetState === undefined) {
      const needed =
        !Object.keys(this.previous).length ||
        Object.values(this.previous).some((record) => record.closure);
      const project = needed ? this.project() : undefined;
      const fileSet =
        project &&
        attempt(() => new FileSet(project.roots, project.repository));
      this.fileSetState = fileSet ?? null;
      // Globbed before any scan, the directories of imports the lock records need no check for later changes.
      this.previousImportsKey =
        fileSet &&
        attempt(() => fileSet.key(importsOf(Object.values(this.previous))));
    }
    return this.fileSetState ?? undefined;
  }

  /** Whether no file was added or deleted since the writing run, so that every import resolves as it did. */
  private get sameFiles(): boolean {
    this.sameFilesValue ??=
      !!this.fileSet() &&
      this.previousFileSet !== undefined &&
      this.previousFileSet === this.previousImportsKey;
    return this.sameFilesValue;
  }

  /**
   * Opens the cache for one run, or gives undefined where extraction reads
   * what the cache cannot key: the code around each message, and files
   * that only auto JSX injection extracts from.
   */
  static open(
    options: ExtractionCacheOptions,
    pkg: GTLibrary,
    validate: boolean,
    parsingFlags: ResolvedGTParsingFlags,
    parsingOptions: ParsingConfigOptions
  ): ExtractionCache | undefined {
    if (
      parsingFlags.includeSourceCodeContext ||
      parsingFlags.enableAutoJsxInjection
    ) {
      return undefined;
    }
    try {
      return new ExtractionCache(
        options,
        validate,
        {
          version: CACHE_VERSION,
          cli: PACKAGE_VERSION,
          pkg,
          parsingFlags,
          parsingOptions,
        },
        parsingOptions
      );
    } catch {
      return undefined;
    }
  }

  /**
   * The scan results of `files`, in file order: a cached file's from its
   * record, the others' from `scan`, which gets them each scanned alone.
   */
  async extract(
    files: readonly string[],
    context: ScanContext,
    scan: (files: readonly string[]) => Promise<ScanResult[]>
  ): Promise<ScanResult[]> {
    const fresh = files.filter((file) => {
      const record = this.previous[toLockPath(file)];
      return !!record?.entries && this.isFresh(file, record);
    });
    const content =
      fresh.length &&
      (this.options.translationFile || this.options.loadSourceContent) &&
      !this.validate
        ? await this.loadContent(fresh)
        : undefined;
    const cached = new Map<string, ScanResult>();
    for (const file of fresh) {
      const result = this.replay(file, content);
      if (result) cached.set(file, result);
    }

    const pkgs = GT_LIBRARIES_UPSTREAM[context.pkg];
    const stale = files.filter((file) => {
      if (cached.has(file)) return false;
      const code = this.files.read(file)?.code;
      // As scanFiles does, without reading the file again in a thread.
      return code === undefined || mayHaveTranslationEntryPoints(code, pkgs);
    });
    const scanned = new Map<string, ScanResult>();
    // A scan may read other files, whose record needs the file set as it was before the scan.
    if (stale.length) {
      this.project();
      this.fileSet()?.startScans();
    }
    const results = await scan(stale);
    for (const result of results) {
      addAll(this.readHashes, result.reads?.hashes);
      addAll(this.resolutions, result.reads?.resolutions);
      addAll(this.typeImports, result.reads?.typeImports);
      for (const [file, specifiers] of Object.entries(result.imports ?? {})) {
        this.specifiers.set(path.resolve(file), specifiers);
      }
    }
    for (const [index, result] of results.entries()) {
      const file = stale[index]!;
      await calculateHashes(result.updates);
      this.record(file, result);
      scanned.set(file, result);
    }
    for (const file of cached.keys()) this.carry(toLockPath(file));

    logger.info(
      `Extracted ${stale.length} of ${files.length} files (${cached.size} unchanged)`
    );
    return files.flatMap((file) => {
      const result = cached.get(file) ?? scanned.get(file);
      return result ? [result] : [];
    });
  }

  /** Saves what this run extracted, with the source version of its `updates`, in gt-lock.json. */
  write(updates: Updates): void {
    const effectiveReview = new Map<string, boolean>();
    for (const { metadata } of updates) {
      if (!metadata.hash) continue;
      effectiveReview.set(
        metadata.hash,
        (metadata.requiresReview ?? this.options.requiresReview) === true
      );
    }
    const hashes = [...effectiveReview.keys()].sort();
    const typed = [...this.next.values()].some((record) => record.types);
    // A scan that read a file other than as hashed here may have read other declarations.
    const globals =
      typed &&
      [...this.readHashes.keys()].every((file) => this.readAsHashed(file))
        ? this.globalsKey()
        : undefined;
    const files = this.fileSetState;
    const fileSet =
      files &&
      [...this.next.values()].some((record) => record.closure) &&
      attempt(() => files.key(importsOf(this.next.values())));
    const section: ExtractionCacheSection = {
      version: CACHE_VERSION,
      fingerprint: this.fingerprint,
      ...(fileSet && { fileSet }),
      ...(globals && { globals }),
      sourceVersionId: gtJsonVersionId(
        hashes,
        hashes.filter((hash) => effectiveReview.get(hash))
      ),
      files: Object.fromEntries(
        [...this.next.entries()].sort(([a], [b]) => (a < b ? -1 : 1))
      ),
    };
    writeLockSection(EXTRACTION_CACHE_KEY, section);
  }

  /** Whether a cached file and every file it imports are as when it was scanned. */
  private isFresh(file: string, record: FileRecord): boolean {
    if (record.warnings?.length) {
      if (record.warningsFor !== this.warningsFor) return false;
      if (this.validate && record.warningsFromTranslate) return false;
    }
    if (
      record.types &&
      (this.previousGlobals === undefined ||
        this.globalsKey() !== this.previousGlobals)
    ) {
      return false;
    }
    const key = toLockPath(file);
    if (record.closure === undefined) return this.isUnchanged(key);
    if (!this.sameFiles) return false;
    const closure = record.reads
      ? [key, ...record.reads]
      : this.closureOf(key, this.previous);
    return (
      !!closure &&
      // sameFiles holds only when the project was read.
      closureKey(closure, this.files, this.project()!.configs) ===
        record.closure
    );
  }

  private globalsKey(): string | undefined {
    const project = this.project();
    const fileSet = this.fileSet();
    if (!project || !fileSet) return undefined;
    this.globals ??= globalDeclarationsKey(
      fileSet.files,
      project.allowJs,
      this.files
    );
    return this.globals;
  }

  /** Whether a file is as its record hashed it. */
  private isUnchanged(key: string): boolean {
    const record = this.previous[key];
    return !!record && this.files.read(fromLockPath(key))?.hash === record.hash;
  }

  /** `key` and the files it imports, directly or not, by their `records`; undefined if one has none. */
  private closureOf(
    key: string,
    records: Record<string, FileRecord> | Map<string, FileRecord>
  ): string[] | undefined {
    const get = (file: string) =>
      records instanceof Map ? records.get(file) : records[file];
    const closure = new Set([key]);
    for (const file of closure) {
      const record = get(file);
      if (!record) return undefined;
      for (const imported of record.imports ?? []) closure.add(imported);
    }
    return [...closure].sort();
  }

  /**
   * Loads, once, the translation file of the source locale, or else the
   * source GTJSON file at the recorded version or the branch head.
   */
  private loadContent(
    fresh: readonly string[]
  ): Promise<Record<string, unknown> | undefined> {
    const { translationFile } = this.options;
    if (translationFile) {
      this.content ??= Promise.resolve(loadJSON(translationFile)).then(
        (saved) => (isObject(saved) ? saved : undefined)
      );
      return this.content;
    }
    const load = this.options.loadSourceContent!;
    this.content ??= (async () => {
      const needed = fresh.flatMap(
        (file) => this.previous[toLockPath(file)]?.entries?.map(entryHash) ?? []
      );
      const tryLoad = async (versionId: string | undefined) => {
        try {
          return await load(versionId);
        } catch {
          return undefined;
        }
      };
      const atVersion = this.previousVersionId
        ? await tryLoad(this.previousVersionId)
        : undefined;
      if (atVersion && needed.every((hash) => hash in atVersion)) {
        return atVersion;
      }
      const head = await tryLoad(undefined);
      return atVersion || head ? { ...head, ...atVersion } : undefined;
    })();
    return this.content;
  }

  /** A cached file's scan result, or undefined when `content` cannot give its entries. */
  private replay(
    file: string,
    content: Record<string, unknown> | undefined
  ): ScanResult | undefined {
    const record = this.previous[toLockPath(file)]!;
    const ownPaths = [path.relative(process.cwd(), file)];
    const groups = `derive-temp-id-${toLockPath(file)}-`;
    const updates: Updates = [];
    for (const entry of record.entries!) {
      const {
        hash,
        format = record.format,
        group,
        filePaths: portablePaths,
        metadata: fields = {},
      } = typeof entry === 'string' ? { hash: entry } : entry;
      const filePaths =
        portablePaths === undefined
          ? ownPaths
          : portablePaths &&
            portablePaths.map((file) => fromPortablePath(file));
      const metadata = {
        ...(filePaths && { filePaths }),
        ...fields,
        ...(group !== undefined && { staticId: `${groups}${group}` }),
        hash,
      };
      if (this.validate) {
        // Validation reads only hashes and ids, so it needs no content.
        updates.push({ dataFormat: 'JSX', source: null, metadata });
        continue;
      }
      const source = content?.[hash];
      if (source === undefined || !format) return undefined;
      const update = {
        dataFormat: format,
        source,
        metadata,
      } as Updates[number];
      if (this.options.translationFile && hashUpdate(update) !== hash) {
        return undefined;
      }
      updates.push(update);
    }
    if (
      !this.validate &&
      sourcesKey(updates.map((update) => update.source)) !== record.sources
    ) {
      return undefined;
    }
    return {
      updates,
      errors: [],
      warnings: record.warnings ?? [],
      skippedFiles: [],
      parseErrors: [],
      crossFile: !!record.closure,
    };
  }

  /** Records a file's fresh scan, unless it failed, so a later run can reuse it. */
  private record(file: string, result: ScanResult): void {
    const key = toLockPath(file);
    const hash = this.files.read(file)?.hash;
    if (
      !hash ||
      result.reads?.untracked ||
      !this.readAsHashed(file) ||
      result.errors.length ||
      result.parseErrors.length ||
      result.skippedFiles.length
    ) {
      return;
    }
    const ownPaths = JSON.stringify([path.relative(process.cwd(), file)]);
    const groups = new Map<string, number>();
    const formatCounts = new Map<DataFormat, number>();
    for (const { dataFormat } of result.updates) {
      formatCounts.set(dataFormat, (formatCounts.get(dataFormat) ?? 0) + 1);
    }
    const format = [...formatCounts].reduce<[DataFormat, number] | undefined>(
      (most, entry) => (!most || entry[1] > most[1] ? entry : most),
      undefined
    )?.[0];
    const entries = result.updates.map((update): CachedEntry => {
      const {
        hash: entryHash,
        staticId,
        filePaths,
        ...fields
      } = update.metadata;
      const metadata = Object.fromEntries(
        Object.entries(fields).filter(([, value]) => value !== undefined)
      );
      let group: number | undefined;
      if (staticId) {
        group = groups.get(staticId) ?? groups.size;
        groups.set(staticId, group);
      }
      const entry = {
        ...(update.dataFormat !== format && { format: update.dataFormat }),
        ...(group !== undefined && { group }),
        ...(JSON.stringify(filePaths) !== ownPaths && {
          filePaths: filePaths?.map((file) => toPortablePath(file)) ?? null,
        }),
        ...(Object.keys(metadata).length && { metadata }),
      };
      return Object.keys(entry).length
        ? { hash: entryHash!, ...entry }
        : entryHash!;
    });
    let closure: string | undefined;
    let reads: string[] | undefined;
    if (result.crossFile) {
      try {
        if (result.reads && !result.reads.types) {
          reads = this.graph
            .dependenciesOf(result.reads)
            .filter((file) => file !== key);
          const configs = this.project()?.configs;
          closure = configs && closureKey([key, ...reads], this.files, configs);
        } else {
          closure = this.trackImports(key);
        }
      } catch {
        // As a malformed tsconfig.json makes resolving imports throw.
      }
      if (!closure) return;
      const files = reads ?? this.closureOf(key, this.next) ?? [];
      if (!files.every((file) => this.readAsHashed(fromLockPath(file)))) {
        return;
      }
    }
    this.merge(key, {
      hash,
      entries,
      ...(format && { format }),
      sources: sourcesKey(result.updates.map((update) => update.source)),
      ...(closure && { closure }),
      ...(reads && { reads }),
      ...(result.reads?.types && { types: true as const }),
      ...(result.warnings.length && {
        warnings: result.warnings,
        warningsFor: this.warningsFor,
        ...(!this.validate && { warningsFromTranslate: true as const }),
      }),
    });
  }

  /**
   * Whether the scans read `file` as it is hashed here, if they read it: a
   * file saved between the two would have its result kept under the hash of
   * text the result does not come from.
   */
  private readAsHashed(file: string): boolean {
    const read = this.readHashes.get(path.resolve(file));
    if (!read) return true;
    const hash = this.files.read(file)?.hash;
    return read.size === 1 && hash !== undefined && read.has(hash);
  }

  /** Records the imports of `key` and of the files it imports, and gives the key of that closure. */
  private trackImports(key: string): string | undefined {
    const queue = [key];
    for (const file of queue) {
      if (this.next.get(file)?.imports) continue;
      const absolute = fromLockPath(file);
      const hash = this.files.read(absolute)?.hash;
      const scanned = {
        resolved: [...(this.resolutions.get(absolute) ?? [])],
        targets: [...(this.typeImports.get(absolute) ?? [])],
      };
      const previous = this.previous[file];
      const imports =
        this.sameFiles &&
        previous?.imports &&
        !this.specifiers.has(absolute) &&
        this.isUnchanged(file)
          ? this.graph.withScanned(absolute, previous.imports, scanned)
          : this.graph.importsOf(
              absolute,
              this.specifiers.get(absolute),
              scanned
            );
      if (!hash || !imports) return undefined;
      this.merge(file, { hash, imports });
      queue.push(...imports);
    }
    const closure = this.closureOf(key, this.next);
    const configs = this.project()?.configs;
    return closure && configs && closureKey(closure, this.files, configs);
  }

  /** Keeps a cached file's record, and the records of the files it imports, under what this run found. */
  private carry(key: string): void {
    this.next.set(key, { ...this.previous[key]!, ...this.next.get(key) });
    for (const file of this.closureOf(key, this.previous) ?? []) {
      if (file === key || this.next.get(file)?.imports) continue;
      const previous = this.previous[file]!;
      this.merge(file, {
        hash: previous.hash,
        ...(previous.imports && { imports: previous.imports }),
      });
    }
  }

  private merge(key: string, record: FileRecord): void {
    this.next.set(key, { ...this.next.get(key), ...record });
  }
}

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

const optional = (value: unknown, check: (value: unknown) => boolean) =>
  value === undefined || check(value);

const isString = (value: unknown) => typeof value === 'string';

const isDataFormat = (value: unknown) =>
  DATA_FORMATS.includes(value as DataFormat);

function isCachedEntry(entry: unknown): entry is CachedEntry {
  if (typeof entry === 'string') return true;
  return (
    isObject(entry) &&
    typeof entry.hash === 'string' &&
    optional(entry.format, isDataFormat) &&
    optional(entry.group, Number.isInteger) &&
    optional(entry.filePaths, (paths) => paths === null || isStrings(paths)) &&
    optional(entry.metadata, isObject)
  );
}

function isFileRecord(record: unknown): record is FileRecord {
  return (
    isObject(record) &&
    typeof record.hash === 'string' &&
    optional(
      record.entries,
      (entries) => Array.isArray(entries) && entries.every(isCachedEntry)
    ) &&
    optional(record.format, isDataFormat) &&
    optional(record.imports, isStrings) &&
    optional(record.reads, isStrings) &&
    optional(record.warnings, isStrings) &&
    [record.sources, record.closure, record.warningsFor].every((value) =>
      optional(value, isString)
    ) &&
    [record.warningsFromTranslate, record.types].every((value) =>
      optional(value, (flag) => flag === true)
    )
  );
}

type ProjectState = {
  configs: string;
  roots: string[];
  repository: string | undefined;
  allowJs: boolean;
};

function attempt<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

function importsOf(records: Iterable<FileRecord>): string[] {
  return [...records].flatMap((record) => [
    ...(record.imports ?? []),
    ...(record.reads ?? []),
  ]);
}

function addAll(
  into: Map<string, Set<string>>,
  values: Record<string, readonly string[]> | undefined
): void {
  for (const [file, items] of Object.entries(values ?? {})) {
    const key = path.resolve(file);
    const known = into.get(key) ?? new Set();
    for (const item of items) known.add(item);
    into.set(key, known);
  }
}

function entryHash(entry: CachedEntry): string {
  return typeof entry === 'string' ? entry : entry.hash;
}

function sourcesKey(sources: readonly unknown[]): string {
  return hashText(JSON.stringify(sources));
}

function closureKey(
  closure: readonly string[],
  files: SourceFiles,
  configs: string
): string {
  return hashText(
    JSON.stringify([
      configs,
      closure.map((key) => [key, files.read(fromLockPath(key))?.hash ?? null]),
    ])
  );
}
