import fs from 'node:fs';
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
const GLOB_IGNORE = ['**/node_modules/**', '**/.git/**'];
/** Files that an import can resolve to or a TypeScript program can include. */
const CANDIDATE_FILES = '**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,json}';
/** Files whose content can change what another file's extraction or types read. */
const SOURCE_FILE = /\.(?:[cm]?[jt]sx?|json)$/;
const GLOB_CHARACTERS = /[*?[{]/;
const TYPESCRIPT_FILE = /\.[cm]?tsx?$/;
const JAVASCRIPT_FILE = /\.[cm]?jsx?$/;
/** A top-level import or export, without which a file is a script whose declarations are global. */
const MODULE_SYNTAX = /^(?:import|export)\b(?!\s*[(.])/m;
const GLOBAL_DECLARATION =
  /\bdeclare\s+(?:global|module|namespace)\b|\/\/\/\s*<reference\b/;

/** What a run reads from the project's configuration, once. */
export type ProjectInputs = {
  /** The tsconfig and jsconfig files with what they extend and reference, package.json files and lockfiles. */
  configs: string[];
  /** Directories outside the working directory, or under a dot directory, whose files a config includes or maps imports to. */
  roots: string[];
  /** Whether a config lets a program include JavaScript files. */
  allowJs: boolean;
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

/** The nearest directory holding `dir` that is a git repository or a workspace root. */
function repositoryRoot(dir: string, files: SourceFiles): string | undefined {
  return ancestors(dir).find(
    (ancestor) =>
      fs.existsSync(path.join(ancestor, '.git')) ||
      fs.existsSync(path.join(ancestor, 'pnpm-workspace.yaml')) ||
      readJson5(files.read(path.join(ancestor, 'package.json'))?.code ?? '')
        ?.workspaces !== undefined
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
  };
}

/** Changes whenever something every file's extraction reads changes. */
export function computeFingerprint(
  settings: unknown,
  configs: readonly string[],
  files: SourceFiles
): string {
  const inputs = configs
    .map((file) => [toLockPath(file), files.read(file)?.hash ?? null])
    .sort(([a], [b]) => String(a).localeCompare(String(b)));
  return hashText(JSON.stringify({ settings, inputs }));
}

/**
 * The files an import could resolve to or a TypeScript program could
 * include, as found when the run started: one added or deleted can change
 * what any file imports or what its types read.
 */
export class FileSet {
  /** As lockfile paths. */
  readonly files: string[];
  private readonly listings = new Map<string, string[]>();

  constructor(roots: readonly string[]) {
    const cwd = process.cwd();
    const found = new Set<string>();
    for (const root of [cwd, ...roots]) {
      for (const file of fg.sync(CANDIDATE_FILES, {
        cwd: root,
        absolute: true,
        ignore: GLOB_IGNORE,
      })) {
        found.add(file);
      }
    }
    found.delete(path.join(cwd, 'gt-lock.json'));
    this.files = [...found].map(toLockPath);
  }

  /** A key for the files, with the files next to each of `imports` the glob does not reach: outside the working directory or in a dot directory. */
  key(imports: Iterable<string>): string {
    const dirs = new Set<string>();
    for (const key of imports) {
      if (
        key.startsWith('../') ||
        path.isAbsolute(key) ||
        key.split('/').some((part) => part.startsWith('.') && part !== '..')
      ) {
        const dir = path.dirname(fromLockPath(key));
        dirs.add(dir);
        // A file beside an index's directory can take over its import.
        if (path.basename(key).startsWith('index.')) {
          dirs.add(path.dirname(dir));
        }
      }
    }
    const listed = [...dirs].flatMap((dir) => {
      let names = this.listings.get(dir);
      if (!names) {
        try {
          names = fs.readdirSync(dir);
        } catch {
          names = [];
        }
        this.listings.set(dir, names);
      }
      return names.map((name) => toLockPath(path.join(dir, name)));
    });
    return hashText(
      JSON.stringify([...new Set([...this.files, ...listed])].sort())
    );
  }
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
        target &&
        path.isAbsolute(target) &&
        SOURCE_FILE.test(target) &&
        !isInNodeModules(target)
      ) {
        imports.add(toLockPath(target));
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
