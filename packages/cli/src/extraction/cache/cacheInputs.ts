import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import fg from 'fast-glob';
import JSON5 from 'json5';
import { parse } from '@babel/parser';
import {
  resolveImportTarget,
  type ResolutionMemo,
} from '../../react/jsx/utils/resolveImportPath.js';
import { getSourceParserPlugins } from '../../react/jsx/utils/sourceParserPlugins.js';
import type { ParsingConfigOptions } from '../../types/parsing.js';
import { hashText } from '../../utils/hash.js';
import { importSpecifiers, type ImportSpecifiers } from './importSpecifiers.js';

/** A relative path as the lockfile writes it on every platform: with forward slashes. */
export function toPortablePath(file: string, sep = path.sep): string {
  return file.split(sep).join('/');
}

/** A path the lockfile wrote, with this platform's separators. */
export function fromPortablePath(file: string, sep = path.sep): string {
  return file.split('/').join(sep);
}

/** How the lockfile names a file: relative to the working directory, with forward slashes. */
export function toLockPath(file: string): string {
  return toPortablePath(path.relative(process.cwd(), file));
}

export function fromLockPath(key: string): string {
  return path.resolve(process.cwd(), key);
}

/** The text and hash of each file read in a run, read once. */
export class SourceFiles {
  private readonly files = new Map<
    string,
    { code: string; hash: string } | undefined
  >();

  read(file: string): { code: string; hash: string } | undefined {
    if (!this.files.has(file)) {
      let code: string | undefined;
      try {
        code = fs.readFileSync(file, 'utf8');
      } catch {
        code = undefined;
      }
      this.files.set(
        file,
        code === undefined ? undefined : { code, hash: hashText(code) }
      );
    }
    return this.files.get(file);
  }
}

const LOCKFILES = [
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
];
/** Directories of tools and build output, which hold no file an import resolves to; `.next/types` is globbed when a tsconfig includes it. */
const TOOL_DIRECTORIES = [
  '.git',
  '.next',
  '.turbo',
  '.cache',
  '.vercel',
  '.output',
  '.nuxt',
  '.svelte-kit',
  '.expo',
  '.yarn',
  '.pnpm-store',
  '.idea',
  '.vscode',
  '.husky',
];
const GLOB_IGNORE = [
  '**/node_modules/**',
  ...TOOL_DIRECTORIES.map((dir) => `**/${dir}/**`),
];
/** Files that an import can resolve to or a TypeScript program can include. */
const CANDIDATE_FILES = '**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,json}';
/** Files whose content can change what another file's extraction or types read. */
const SOURCE_FILE = /\.(?:[cm]?[jt]sx?|json)$/;
const GLOB_CHARACTERS = /[*?[{]/;
const TYPESCRIPT_FILE = /\.[cm]?tsx?$/;
const JAVASCRIPT_FILE = /\.[cm]?jsx?$/;
/** A top-level import or export, without which a file is a script whose declarations are global. */
const MODULE_SYNTAX = /^(?:import|export)\b(?!\s*[(.])/m;
/** Every global declaration, augmentation and ambient module starts with `declare`, which a comment can follow, except a UMD module's `export as namespace`. */
const GLOBAL_DECLARATION =
  /\bdeclare\b|\/\/\/\s*<reference\b|\bas(?:\s|\/\*(?:[^*]|\*(?!\/))*\*\/|\/\/[^\n\r\u2028\u2029]*[\n\r\u2028\u2029])+namespace\b/;

/** What a run reads from the project's configuration, once. */
export type ProjectInputs = {
  /** The tsconfig and jsconfig files with what they extend and reference, package.json files and lockfiles. */
  configs: string[];
  /** Directories outside the working directory, or under a dot directory, whose files a config includes or maps imports to. */
  roots: string[];
  /** Whether a config lets a program include JavaScript files. */
  allowJs: boolean;
  /** The git repository or workspace holding the working directory. */
  repository: string | undefined;
};

const isInNodeModules = (file: string) =>
  file.split(path.sep).includes('node_modules');

export function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function readJson5(code: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON5.parse(code.replace(/^﻿/, ''));
    return isObject(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

const strings = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).filter(
    (item): item is string => typeof item === 'string'
  );

function ancestors(dir: string): string[] {
  const dirs = [dir];
  while (path.dirname(dirs.at(-1)!) !== dirs.at(-1)) {
    dirs.push(path.dirname(dirs.at(-1)!));
  }
  return dirs;
}

/** The file a tsconfig `extends` names, as TypeScript finds it, with links followed. */
function extendedConfig(dir: string, target: string): string | undefined {
  const candidates = (base: string) => [
    base,
    `${base}.json`,
    path.join(base, 'tsconfig.json'),
  ];
  const found = (
    target.startsWith('.') || path.isAbsolute(target)
      ? candidates(path.resolve(dir, target))
      : ancestors(dir).flatMap((ancestor) =>
          candidates(path.join(ancestor, 'node_modules', target))
        )
  ).find((file) => fs.statSync(file, { throwIfNoEntry: false })?.isFile());
  return found && fs.realpathSync(found);
}

function extendedConfigs(dir: string, json: Record<string, unknown>): string[] {
  return strings(json.extends).flatMap(
    (target) => extendedConfig(dir, target) ?? []
  );
}

const compilerOptions = (json: Record<string, unknown>) =>
  isObject(json.compilerOptions) ? json.compilerOptions : {};

/** A tsconfig's `baseUrl` and `paths`, with what it extends, each resolved from the file that sets it. */
type PathOptions = {
  baseUrl?: string;
  paths?: { targets: string[]; dir: string };
};

function readPathOptions(
  config: string,
  files: SourceFiles,
  memo: Map<string, PathOptions>
): PathOptions {
  const known = memo.get(config);
  if (known) return known;
  const options: PathOptions = {};
  memo.set(config, options);
  const json = readJson5(files.read(config)?.code ?? '');
  if (!json) return options;
  const dir = path.dirname(config);
  for (const extended of extendedConfigs(dir, json)) {
    Object.assign(options, readPathOptions(extended, files, memo));
  }
  const own = compilerOptions(json);
  if (typeof own.baseUrl === 'string') {
    options.baseUrl = path.resolve(dir, own.baseUrl);
  }
  if (isObject(own.paths)) {
    options.paths = {
      targets: Object.values(own.paths).flatMap(strings),
      dir,
    };
  }
  return options;
}

const isWithin = (dir: string, file: string) => {
  const relative = path.relative(dir, file);
  return !relative.startsWith('..') && !path.isAbsolute(relative);
};

/** The git checkout holding `dir`, or else the nearest workspace root, since a nested workspace can map imports to its checkout's other directories. */
function repositoryRoot(dir: string, files: SourceFiles): string | undefined {
  const dirs = ancestors(dir);
  return (
    dirs.find((ancestor) => fs.existsSync(path.join(ancestor, '.git'))) ??
    dirs.find(
      (ancestor) =>
        fs.existsSync(path.join(ancestor, 'pnpm-workspace.yaml')) ||
        readJson5(files.read(path.join(ancestor, 'package.json'))?.code ?? '')
          ?.workspaces !== undefined
    )
  );
}

/** The directory whose files a path pattern can match. */
function staticRoot(pattern: string): string {
  const segments = pattern.split(path.sep);
  const glob = segments.findIndex((segment) => GLOB_CHARACTERS.test(segment));
  if (glob !== -1) return segments.slice(0, glob).join(path.sep) || path.sep;
  return path.extname(pattern) ? path.dirname(pattern) : pattern;
}

/**
 * Reads the files whose content changes how every file resolves or types:
 * the tsconfig and jsconfig files with what they extend and reference,
 * package.json files and lockfiles; and the directories past the project's
 * own files whose files those configs include or map imports to.
 */
export function readProjectInputs(files: SourceFiles): ProjectInputs {
  const cwd = process.cwd();
  const inputs = new Set(
    fg.sync(['**/{tsconfig,jsconfig}*.json', '**/package.json'], {
      cwd,
      absolute: true,
      ignore: GLOB_IGNORE,
    })
  );
  for (const dir of ancestors(cwd)) {
    for (const name of dir === cwd
      ? LOCKFILES
      : ['tsconfig.json', 'jsconfig.json', 'package.json', ...LOCKFILES]) {
      if (fs.existsSync(path.join(dir, name))) inputs.add(path.join(dir, name));
    }
  }
  const visited = new Set<string>();
  const patterns: string[] = [];
  const pathOptions = new Map<string, PathOptions>();
  let allowJs = false;
  const queue = [...inputs].filter((file) =>
    /^[tj]sconfig.*\.json$/.test(path.basename(file))
  );
  for (const config of queue) {
    if (visited.has(config)) continue;
    visited.add(config);
    inputs.add(config);
    const json = readJson5(files.read(config)?.code ?? '');
    if (!json) continue;
    const dir = path.dirname(config);
    queue.push(...extendedConfigs(dir, json));
    for (const reference of Array.isArray(json.references)
      ? json.references
      : []) {
      if (!isObject(reference) || typeof reference.path !== 'string') continue;
      const referenced = path.resolve(dir, reference.path);
      queue.push(
        referenced.endsWith('.json')
          ? referenced
          : path.join(referenced, 'tsconfig.json')
      );
    }
    for (const pattern of [...strings(json.include), ...strings(json.files)]) {
      patterns.push(path.resolve(dir, pattern));
    }
    const options = compilerOptions(json);
    if (options.allowJs === true) allowJs = true;
    for (const root of strings(options.typeRoots)) {
      patterns.push(path.resolve(dir, root));
    }
    const { baseUrl, paths } = readPathOptions(config, files, pathOptions);
    for (const target of paths?.targets ?? []) {
      patterns.push(path.resolve(baseUrl ?? paths!.dir, target));
    }
  }
  const repository = repositoryRoot(cwd, files);
  const roots = new Set<string>();
  for (const pattern of patterns) {
    let root = staticRoot(pattern);
    if (repository && !isWithin(repository, root)) {
      if (!isWithin(root, repository)) continue;
      root = repository;
    }
    const relative = path.relative(cwd, root);
    if (
      !isInNodeModules(root) &&
      (path.isAbsolute(relative) ||
        relative.split(path.sep).some((segment) => segment.startsWith('.')))
    ) {
      roots.add(root);
    }
  }
  return {
    configs: [...inputs].filter((file) => fs.existsSync(file)),
    roots: [...roots],
    allowJs,
    repository,
  };
}

/** Changes whenever something every file's extraction reads changes. */
export function computeFingerprint(settings: unknown): string {
  return hashText(JSON.stringify(settings));
}

/** Of the configs that change how imports resolve and types read, which only a file that reads other files depends on. */
export function configsKey(
  configs: readonly string[],
  files: SourceFiles
): string {
  const inputs = configs
    .map((file) => [toLockPath(file), files.read(file)?.hash ?? null])
    .sort(([a], [b]) => String(a).localeCompare(String(b)));
  return hashText(JSON.stringify(inputs));
}

/**
 * The files an import could resolve to or a TypeScript program could
 * include, as found when the run started: one added or deleted can change
 * what any file imports or what its types read.
 */
export class FileSet {
  /** As lockfile paths. */
  readonly files: string[];
  private readonly globs = new Map<string, Glob>();
  private readonly projectGlobs: Glob[];
  private scansStarted: number | undefined;

  constructor(
    roots: readonly string[],
    private readonly repository: string | undefined
  ) {
    const cwd = process.cwd();
    this.projectGlobs = [cwd, ...roots].map((root) => this.glob(root));
    const found = new Set(this.projectGlobs.flatMap((glob) => glob.files));
    found.delete(toLockPath(path.join(cwd, 'gt-lock.json')));
    this.files = [...found];
  }

  /** Marks when this run's scans start, after which a directory that changes may no longer hold the files they saw. */
  startScans(): void {
    this.scansStarted ??= Date.now();
  }

  /**
   * A key for the files, with those around each of `imports` that the
   * project's glob does not reach; undefined if, once the scans started,
   * a directory changed after it was globbed, or after the scans started
   * for one globbed later.
   */
  key(imports: Iterable<string>): string | undefined {
    const cwd = process.cwd();
    const roots = new Set<string>();
    const shallowRoots = new Set<string>();
    const levelRoots = new Set<string>();
    for (const key of imports) {
      const file = fromLockPath(key);
      if (isWithin(cwd, file)) {
        if (key.split('/').some((part) => TOOL_DIRECTORIES.includes(part))) {
          roots.add(path.dirname(file));
        }
        continue;
      }
      // The subtree holding the import, where a new file can take it over.
      const common = ancestors(cwd).find((dir) => isWithin(dir, file));
      const subtree =
        common &&
        path.join(common, path.relative(common, file).split(path.sep)[0]!);
      if (
        subtree &&
        (this.repository
          ? isWithin(this.repository, subtree)
          : common !== path.parse(common).root &&
            !isWithin(subtree, os.homedir()))
      ) {
        roots.add(subtree);
        // A file beside the subtree, such as shared.ts beside shared/, can take over the import.
        levelRoots.add(common);
      } else {
        shallowRoots.add(path.dirname(path.dirname(file)));
      }
    }
    const globs = [
      ...[...roots].map((root) => this.glob(root)),
      ...[...shallowRoots].map((root) => this.glob(root, 2)),
      ...[...levelRoots].map((root) => this.glob(root, 1)),
    ];
    if (
      this.scansStarted !== undefined &&
      [...this.projectGlobs, ...globs].some((glob) => glob.changed())
    ) {
      return undefined;
    }
    const files = new Set([
      ...this.files,
      ...globs.flatMap((glob) => glob.files),
    ]);
    return hashText(JSON.stringify([...files].sort()));
  }

  private glob(root: string, deep = Infinity): Glob {
    const memo = `${deep}\0${root}`;
    let glob = this.globs.get(memo);
    if (!glob) {
      const list = () =>
        fg.sync(CANDIDATE_FILES, {
          cwd: root,
          absolute: true,
          dot: true,
          deep,
          ignore: GLOB_IGNORE,
          suppressErrors: true,
        });
      const time = Date.now();
      const found = list();
      const directories = directoriesOf(root, found);
      const scansStarted = this.scansStarted;
      let changed: () => boolean;
      if (scansStarted === undefined) {
        const times = directories.map(modifiedAt);
        let result: boolean | undefined;
        changed = () => {
          if (result !== undefined) return result;
          const moved = new Set(
            directories.filter((dir, index) => modifiedAt(dir) !== times[index])
          );
          if (!moved.size) return (result = false);
          const relisted = list();
          // A directory also changes for a file that is not a candidate, as gt-lock.json is, or for one removed and restored.
          result =
            !sameList(relisted, found) ||
            relisted.some(
              (file) =>
                moved.has(path.dirname(file)) &&
                path.basename(file) !== 'gt-lock.json' &&
                writtenAfter(createdAt(file), time)
            );
          return result;
        };
      } else {
        // Globbed during or after the scans, it may hold a file they did not see.
        const late = directories.some((dir) =>
          changedSince(modifiedAt(dir), scansStarted)
        );
        changed = () => late;
      }
      glob = { files: found.map(toLockPath), changed };
      this.globs.set(memo, glob);
    }
    return glob;
  }
}

type Glob = {
  /** As lockfile paths. */
  files: string[];
  /** Whether a directory of the glob changed since it was taken, or since the scans started for one taken after. */
  changed: () => boolean;
};

function sameList(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const known = new Set(b);
  return a.every((file) => known.has(file));
}

/** `root` and every directory between it and one of `files`. */
function directoriesOf(root: string, files: readonly string[]): string[] {
  const directories = new Set([root]);
  for (const file of files) {
    for (
      let dir = path.dirname(file);
      dir.length > root.length && !directories.has(dir);
      dir = path.dirname(dir)
    ) {
      directories.add(dir);
    }
  }
  return [...directories];
}

/** When a file, or the link that names it, was last written, renamed or created, or undefined if it or its target is gone. */
function createdAt(file: string): number | undefined {
  try {
    const entry = fs.lstatSync(file);
    return entry.isSymbolicLink()
      ? Math.max(entry.ctimeMs, fs.statSync(file).ctimeMs)
      : entry.ctimeMs;
  } catch {
    return undefined;
  }
}

/** When a directory last had an entry added or removed, or undefined if it is gone. */
function modifiedAt(dir: string): number | undefined {
  try {
    return fs.statSync(dir).mtimeMs;
  } catch {
    return undefined;
  }
}

/** Whether a modification time is after `time`, or may be. */
export function changedSince(
  mtimeMs: number | undefined,
  time: number
): boolean {
  if (mtimeMs === undefined) return true;
  // File systems round modification times down, to two seconds on FAT and 10 ms on exFAT, and Linux dates them by a clock that lags by a tick.
  return mtimeMs >= time - (mtimeMs % 1000 === 0 ? 2000 : 20);
}

/**
 * Whether a file was written after `time`, the start of a glob that found
 * it, or may have been. A time rounded as FAT or exFAT rounds is read as
 * `changedSince` reads one; another written in the millisecond of `time`
 * reads as found as it is.
 */
export function writtenAfter(
  ctimeMs: number | undefined,
  time: number
): boolean {
  if (ctimeMs === undefined) return true;
  return ctimeMs % 10 === 0
    ? changedSince(ctimeMs, time)
    : Math.floor(ctimeMs) > time;
}

/**
 * A key for the text of the files of `files` that can declare types for
 * every file of a program: scripts, and files with global declarations,
 * module augmentations or references. A file is counted on its syntax
 * alone, so some that declare nothing are counted too.
 */
export function globalDeclarationsKey(
  files: readonly string[],
  allowJs: boolean,
  sources: SourceFiles
): string {
  const declarations = files.flatMap((key) => {
    if (!TYPESCRIPT_FILE.test(key) && !(allowJs && JAVASCRIPT_FILE.test(key))) {
      return [];
    }
    const source = sources.read(fromLockPath(key));
    return source &&
      (!MODULE_SYNTAX.test(source.code) || GLOBAL_DECLARATION.test(source.code))
      ? [[key, source.hash]]
      : [];
  });
  return hashText(JSON.stringify(declarations));
}

/** What a scan found a file imports: specifiers it resolved, and files TypeScript resolved imports to. */
export type ScannedImports = {
  resolved: readonly string[];
  targets: readonly string[];
};

/** Resolves the project files a file imports, which its types and followed functions read. */
export class ImportGraph {
  private readonly resolved = new Map<string, string | null>();
  private readonly memo: ResolutionMemo = { configs: new Map() };
  private readonly manifests = new Map<string, boolean>();

  constructor(
    private readonly parsingOptions: ParsingConfigOptions,
    private readonly files: SourceFiles
  ) {}

  /**
   * The project files `file` imports, as lockfile paths: by the specifiers
   * its syntax tree names, parsed here unless given, and by what its scan
   * resolved. Undefined when it cannot be read or parsed.
   */
  importsOf(
    file: string,
    named: ImportSpecifiers | undefined,
    { resolved, targets }: ScannedImports
  ): string[] | undefined {
    const source = this.files.read(file);
    if (!source) return;
    let specifiers = named;
    if (!specifiers && !file.endsWith('.json')) {
      try {
        specifiers = importSpecifiers(
          parse(source.code, {
            sourceType: 'module',
            plugins: getSourceParserPlugins(file),
          })
        );
      } catch {
        return;
      }
    }
    return this.resolveAll(
      file,
      [...(specifiers?.specifiers ?? []), ...resolved],
      specifiers?.references ?? [],
      targets
    );
  }

  /**
   * The project files a scan depends on, as lockfile paths: those it read,
   * and those the specifiers it resolved resolve to, with the package.json
   * files on the way.
   */
  dependenciesOf(reads: {
    hashes: Record<string, readonly string[]>;
    resolutions: Record<string, readonly string[]>;
  }): string[] {
    const dependencies = new Set(
      Object.keys(reads.hashes)
        .filter((file) => !isInNodeModules(file))
        .map((file) => toLockPath(file))
    );
    for (const [file, specifiers] of Object.entries(reads.resolutions)) {
      for (const target of this.resolveAll(file, specifiers, [], [])) {
        dependencies.add(target);
      }
    }
    return [...dependencies].sort();
  }

  /** `imports` with what the scan of `file` found it imports. */
  withScanned(
    file: string,
    imports: readonly string[],
    { resolved, targets }: ScannedImports
  ): string[] {
    return [
      ...new Set([...imports, ...this.resolveAll(file, resolved, [], targets)]),
    ].sort();
  }

  private resolveAll(
    file: string,
    specifiers: readonly string[],
    references: readonly string[],
    targets: readonly string[]
  ): string[] {
    const imports = new Set<string>();
    const add = (target: string | null) => {
      if (
        !target ||
        !path.isAbsolute(target) ||
        !SOURCE_FILE.test(target) ||
        isInNodeModules(target)
      ) {
        return;
      }
      imports.add(toLockPath(target));
      for (const manifest of this.manifestsBetween(
        path.dirname(file),
        target
      )) {
        imports.add(toLockPath(manifest));
      }
    };
    for (const target of targets) add(target);
    for (const specifier of new Set(specifiers)) {
      add(this.resolve(file, specifier));
    }
    for (const reference of references) {
      const target = path.resolve(path.dirname(file), reference);
      if (fs.existsSync(target)) add(target);
    }
    return [...imports].sort();
  }

  /** The package.json files that resolution can read from `dir` to `target`: in the directories that hold the target but not `dir`. */
  private manifestsBetween(dir: string, target: string): string[] {
    const manifests: string[] = [];
    let current = path.dirname(target);
    while (!isWithin(current, dir) && !isInNodeModules(current)) {
      const manifest = path.join(current, 'package.json');
      let exists = this.manifests.get(manifest);
      if (exists === undefined) {
        exists = fs.existsSync(manifest);
        this.manifests.set(manifest, exists);
      }
      if (exists) manifests.push(manifest);
      if (path.dirname(current) === current) break;
      current = path.dirname(current);
    }
    return manifests;
  }

  private resolve(file: string, specifier: string): string | null {
    const key = `${path.dirname(file)}\0${specifier}`;
    let target = this.resolved.get(key);
    if (target === undefined) {
      target = resolveImportTarget(
        file,
        specifier,
        this.parsingOptions,
        new Map(),
        this.memo
      );
      this.resolved.set(key, target);
    }
    return target;
  }
}
