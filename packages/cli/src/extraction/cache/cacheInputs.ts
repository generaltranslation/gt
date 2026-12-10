import fs from 'node:fs';
import path from 'node:path';
import fg from 'fast-glob';
import { parse } from '@babel/parser';
import { loadConfig } from 'tsconfig-paths';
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

const DECLARATION_FILE = /\.d\.[cm]?ts$/;
/** Declares types for files that do not import it: a script, or a module that augments others. */
const AMBIENT_DECLARATION = /\bdeclare\s+(?:global|module|namespace)\b/;
const MODULE_SYNTAX = /^\s*(?:import|export)\b/m;
const COMMONJS_SYNTAX = /\b(?:module\.exports|exports\.\w|require\s*\()/;
/** In a config whose program includes JavaScript files. */
const INCLUDES_JS = /"(?:allowJs|checkJs)"\s*:\s*true/;
const LOCKFILES = [
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
];
const TSCONFIG_EXTENDS = /"extends"\s*:\s*(\[[^\]]*\]|"[^"]*")/;

/**
 * The files whose content changes how every file resolves or types: the
 * tsconfig and jsconfig files with what they extend, package.json and
 * lockfiles, declaration files, and TypeScript files, or JavaScript files
 * where a config includes them, that declare types for files that do not
 * import them.
 */
function projectInputs(files: SourceFiles): string[] {
  const cwd = process.cwd();
  const inputs = new Set<string>();
  const ignore = ['**/node_modules/**'];
  for (const file of fg.sync(
    ['**/{tsconfig,jsconfig}*.json', '**/package.json'],
    { cwd, absolute: true, ignore }
  )) {
    inputs.add(file);
  }
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    for (const name of ['tsconfig.json', 'jsconfig.json', 'package.json']) {
      if (dir !== cwd && fs.existsSync(path.join(dir, name))) {
        inputs.add(path.join(dir, name));
      }
    }
    for (const name of LOCKFILES) {
      if (fs.existsSync(path.join(dir, name))) inputs.add(path.join(dir, name));
    }
    if (path.dirname(dir) === dir) break;
  }
  const configs = [...inputs].filter((file) =>
    /^[tj]sconfig.*\.json$/.test(path.basename(file))
  );
  while (configs.length) {
    const config = configs.pop()!;
    const extended = TSCONFIG_EXTENDS.exec(files.read(config)?.code ?? '');
    if (!extended) continue;
    let targets: unknown;
    try {
      targets = JSON.parse(extended[1]!);
    } catch {
      continue;
    }
    for (const target of [targets].flat()) {
      if (typeof target !== 'string' || !target.startsWith('.')) continue;
      const file = path.resolve(path.dirname(config), target);
      const withExtension = file.endsWith('.json') ? file : `${file}.json`;
      if (!inputs.has(withExtension) && fs.existsSync(withExtension)) {
        inputs.add(withExtension);
        configs.push(withExtension);
      }
    }
  }
  const readsJs = [...inputs].some(
    (file) =>
      path.basename(file).startsWith('jsconfig') ||
      INCLUDES_JS.test(files.read(file)?.code ?? '')
  );
  const sources = readsJs
    ? '**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'
    : '**/*.{ts,tsx,mts,cts}';
  for (const file of fg.sync(sources, { cwd, absolute: true, ignore })) {
    const code = files.read(file)?.code ?? '';
    const script = !MODULE_SYNTAX.test(code);
    if (
      /\.[cm]?jsx?$/.test(file)
        ? script && !COMMONJS_SYNTAX.test(code)
        : DECLARATION_FILE.test(file) ||
          AMBIENT_DECLARATION.test(code) ||
          script
    ) {
      inputs.add(file);
    }
  }
  return [...inputs];
}

/** Changes whenever something every file's extraction reads changes. */
export function computeFingerprint(
  settings: unknown,
  files: SourceFiles
): string {
  const inputs = projectInputs(files)
    .map((file) => [toLockPath(file), files.read(file)?.hash ?? null])
    .sort(([a], [b]) => String(a).localeCompare(String(b)));
  return hashText(JSON.stringify({ settings, inputs }));
}

/** Marks an unresolved `/// <reference path>`, which resolves relative to its file only. */
const REFERENCE_PREFIX = '///';
/** Files whose content can change what another file's extraction or types read. */
const SOURCE_FILE = /\.(?:[cm]?[jt]sx?|json)$/;
const RESOLVED_EXTENSIONS = [
  '.tsx',
  '.ts',
  '.jsx',
  '.js',
  '.mts',
  '.cts',
  '.mjs',
  '.cjs',
  '.d.ts',
  '.d.mts',
  '.d.cts',
];
/** A file's extension, both parts of a declaration file's. */
const EXTENSION = /(?:\.d)?\.[cm]?ts$|\.[^.]*$/;

export type FileImports = {
  /** The project files the file imports, as lockfile paths. */
  imports: string[];
  /** Specifiers that resolve to no file, which a new file could resolve. */
  unresolved: string[];
  /** Where a new file would change what a specifier resolves to: the earlier targets of a tsconfig `paths` alias, as lockfile paths. */
  probes?: string[];
  /** The files that could take the place of an import or a probe, if any exist. */
  shadows?: string;
};

/** What a scan found a file imports: specifiers it resolved, and files TypeScript resolved imports to. */
export type ScannedImports = {
  resolved: readonly string[];
  targets: readonly string[];
};

type PathsConfig = { baseUrl: string; patterns: [string, string[]][] } | null;

/** Resolves the project files a file imports, which its types and followed functions read. */
export class ImportGraph {
  private readonly resolved = new Map<string, string | null>();
  private readonly listings = new Map<string, string[]>();
  private readonly pathsConfigs = new Map<string, PathsConfig>();
  private readonly memo: ResolutionMemo = { configs: new Map() };

  constructor(
    private readonly parsingOptions: ParsingConfigOptions,
    private readonly files: SourceFiles
  ) {}

  /**
   * What `file` imports: by the specifiers its syntax tree names, parsed
   * here unless given, and by `resolved`, those its scan resolved. Undefined
   * when it cannot be read or parsed.
   */
  importsOf(
    file: string,
    named: ImportSpecifiers | undefined,
    { resolved, targets }: ScannedImports
  ): FileImports | undefined {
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
    const found = this.resolveAll(
      file,
      [...(specifiers?.specifiers ?? []), ...resolved],
      specifiers?.references ?? [],
      targets
    );
    return {
      ...found,
      ...withShadows(this.shadowsOf(found.imports, found.probes ?? [])),
    };
  }

  /** `imports` with what the scan of `file` found it imports. */
  withScanned(
    file: string,
    imports: FileImports,
    { resolved, targets }: ScannedImports
  ): FileImports {
    if (!resolved.length && !targets.length) return imports;
    const found = this.resolveAll(file, resolved, [], targets);
    const merged = {
      imports: union(imports.imports, found.imports),
      unresolved: union(imports.unresolved, found.unresolved),
      probes: union(imports.probes ?? [], found.probes ?? []),
    };
    return {
      imports: merged.imports,
      unresolved: merged.unresolved,
      ...(merged.probes.length && { probes: merged.probes }),
      ...withShadows(this.shadowsOf(merged.imports, merged.probes)),
    };
  }

  private resolveAll(
    file: string,
    specifiers: readonly string[],
    references: readonly string[],
    targets: readonly string[]
  ): Omit<FileImports, 'shadows'> {
    const imports = new Set<string>();
    const unresolved = new Set<string>();
    const probes = new Set<string>();
    for (const target of targets) {
      if (this.isProjectFile(target)) imports.add(toLockPath(target));
    }
    const resolutions = [
      ...[...new Set(specifiers)].map((specifier) => {
        for (const probe of this.probesOf(file, specifier)) {
          probes.add(toLockPath(probe));
        }
        return [specifier, this.resolve(file, specifier), false] as const;
      }),
      ...references.map(
        (specifier) =>
          [specifier, this.resolveReference(file, specifier), true] as const
      ),
    ];
    for (const [specifier, target, reference] of resolutions) {
      if (target === null) {
        unresolved.add(
          reference ? `${REFERENCE_PREFIX}${specifier}` : specifier
        );
      } else if (target) {
        imports.add(toLockPath(target));
      }
    }
    return {
      imports: [...imports].sort(),
      unresolved: [...unresolved].sort(),
      ...(probes.size && { probes: [...probes].sort() }),
    };
  }

  /** Whether each of `specifiers` still resolves to no file from `file`. */
  stillUnresolved(file: string, specifiers: readonly string[]): boolean {
    return specifiers.every((specifier) =>
      specifier.startsWith(REFERENCE_PREFIX)
        ? this.resolveReference(
            file,
            specifier.slice(REFERENCE_PREFIX.length)
          ) === null
        : this.resolve(file, specifier) === null
    );
  }

  /** A key for the files that could shadow `imports`, or fill `probes`, were they added or removed. */
  shadowsOf(
    imports: readonly string[],
    probes: readonly string[]
  ): string | undefined {
    const shadows = imports.map((key) => {
      const target = fromLockPath(key);
      const names = this.candidates(target);
      if (path.basename(target).startsWith('index.')) {
        names.push(
          ...this.candidates(path.dirname(target)).map((name) => `../${name}`)
        );
      }
      return names;
    });
    for (const key of probes) {
      const probe = fromLockPath(key);
      shadows.push([
        ...this.candidates(probe, true),
        ...this.candidates(path.join(probe, 'index'), true).map(
          (name) => `index/${name}`
        ),
      ]);
    }
    return shadows.some((names) => names.length)
      ? hashText(JSON.stringify(shadows))
      : undefined;
  }

  /**
   * The project file a specifier resolves to, null when it resolves to
   * nothing, or undefined for a package or built-in module, which the
   * fingerprint covers.
   */
  private resolve(file: string, specifier: string): string | null | undefined {
    const key = `${path.dirname(file)}\0${specifier}`;
    if (!this.resolved.has(key)) {
      this.resolved.set(
        key,
        resolveImportTarget(
          file,
          specifier,
          this.parsingOptions,
          new Map(),
          this.memo
        )
      );
    }
    const target = this.resolved.get(key) ?? null;
    if (target === null) return null;
    return this.isProjectFile(target) ? target : undefined;
  }

  private isProjectFile(target: string): boolean {
    return (
      path.isAbsolute(target) &&
      SOURCE_FILE.test(target) &&
      !target.split(path.sep).includes('node_modules')
    );
  }

  private resolveReference(file: string, specifier: string): string | null {
    const target = path.resolve(path.dirname(file), specifier);
    return fs.existsSync(target) ? target : null;
  }

  /** Every target a tsconfig `paths` pattern, or the match-all one the resolver adds, maps `specifier` to: an added file there could take its place. */
  private probesOf(file: string, specifier: string): string[] {
    if (specifier.startsWith('.') || path.isAbsolute(specifier)) return [];
    const dir = path.dirname(file);
    if (!this.pathsConfigs.has(dir)) {
      const config = loadConfig(dir);
      this.pathsConfigs.set(
        dir,
        config.resultType === 'success'
          ? {
              baseUrl: config.absoluteBaseUrl,
              patterns: Object.entries({
                '*': ['*'],
                ...config.paths,
              }),
            }
          : null
      );
    }
    const config = this.pathsConfigs.get(dir);
    if (!config) return [];
    return config.patterns.flatMap(([pattern, targets]) => {
      const star = pattern.indexOf('*');
      const [prefix, suffix] =
        star === -1
          ? [pattern, '']
          : [pattern.slice(0, star), pattern.slice(star + 1)];
      if (
        star === -1
          ? specifier !== pattern
          : !specifier.startsWith(prefix) ||
            !specifier.endsWith(suffix) ||
            specifier.length < prefix.length + suffix.length
      ) {
        return [];
      }
      const matched = specifier.slice(
        prefix.length,
        specifier.length - suffix.length
      );
      return targets.map((target) =>
        path.resolve(config.baseUrl, target.replace('*', matched))
      );
    });
  }

  /**
   * The names next to `target` that a specifier resolving to it could
   * resolve to instead; with `self`, `target` itself too, for a path that
   * names no file yet.
   */
  private candidates(target: string, self = false): string[] {
    const dir = path.dirname(target);
    const base = path.basename(target);
    const stem = base.replace(EXTENSION, '');
    if (!this.listings.has(dir)) {
      let names: string[] = [];
      try {
        names = fs.readdirSync(dir);
      } catch {
        names = [];
      }
      this.listings.set(dir, names);
    }
    const stems = self ? [stem, base] : [stem];
    return this.listings
      .get(dir)!
      .filter(
        (name) =>
          (self || name !== base) &&
          stems.some(
            (candidate) =>
              name === candidate ||
              (name.startsWith(`${candidate}.`) &&
                RESOLVED_EXTENSIONS.includes(name.slice(candidate.length)))
          )
      )
      .sort();
  }
}

function union(a: readonly string[], b: readonly string[]): string[] {
  return [...new Set([...a, ...b])].sort();
}

function withShadows(shadows: string | undefined): { shadows?: string } {
  return shadows === undefined ? {} : { shadows };
}
