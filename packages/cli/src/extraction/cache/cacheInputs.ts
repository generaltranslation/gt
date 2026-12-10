import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import fg from 'fast-glob';
import { resolveImportPath } from '../../react/jsx/utils/resolveImportPath.js';
import type { ParsingConfigOptions } from '../../types/parsing.js';

export function hashText(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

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
 * lockfiles, declaration files, and TypeScript files that declare types for
 * files that do not import them.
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
  for (const file of fg.sync('**/*.{ts,tsx,mts,cts}', {
    cwd,
    absolute: true,
    ignore,
  })) {
    const code = files.read(file)?.code ?? '';
    if (
      DECLARATION_FILE.test(file) ||
      AMBIENT_DECLARATION.test(code) ||
      !MODULE_SYNTAX.test(code)
    ) {
      inputs.add(file);
    }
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
  const configs = [...inputs].filter((file) => file.endsWith('config.json'));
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

/**
 * Module specifiers in a file. It over-approximates, also finding specifiers
 * in comments and strings, since a missed import would go unchecked.
 */
const SPECIFIER = /\b(?:from|import|require)\s*\(?\s*(['"`])([^'"`$\n]+)\1/g;
const REFERENCE = /<reference\s+path\s*=\s*(['"])([^'"\n]+)\1/g;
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
];

export type FileImports = {
  /** The project files the file imports, as lockfile paths. */
  imports: string[];
  /** Specifiers that resolve to no file, which a new file could resolve. */
  unresolved: string[];
  /** The files that could take the place of an import, if any exist. */
  shadows?: string;
};

/** Resolves the project files a file imports, which its types and followed functions read. */
export class ImportGraph {
  private readonly resolved = new Map<string, string | null>();
  private readonly listings = new Map<string, string[]>();

  constructor(
    private readonly parsingOptions: ParsingConfigOptions,
    private readonly files: SourceFiles
  ) {}

  importsOf(file: string): FileImports | undefined {
    const source = this.files.read(file);
    if (!source) return;
    const imports = new Set<string>();
    const unresolved = new Set<string>();
    if (!file.endsWith('.json')) {
      for (const [specifier, reference] of [
        ...[...source.code.matchAll(SPECIFIER)].map(
          (match) => [match[2]!, false] as const
        ),
        ...[...source.code.matchAll(REFERENCE)].map(
          (match) => [match[2]!, true] as const
        ),
      ]) {
        const target = reference
          ? this.resolveReference(file, specifier)
          : this.resolve(file, specifier);
        if (target === null) {
          unresolved.add(
            reference ? `${REFERENCE_PREFIX}${specifier}` : specifier
          );
        } else if (target && SOURCE_FILE.test(target)) {
          imports.add(toLockPath(target));
        }
      }
    }
    const sortedImports = [...imports].sort();
    return {
      imports: sortedImports,
      unresolved: [...unresolved].sort(),
      ...withShadows(this.shadowsOf(sortedImports)),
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

  /** A key for the files that could shadow `imports` were they added or removed. */
  shadowsOf(imports: readonly string[]): string | undefined {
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
        resolveImportPath(file, specifier, this.parsingOptions, new Map())
      );
    }
    const target = this.resolved.get(key) ?? null;
    if (target === null) return null;
    return path.isAbsolute(target) &&
      !target.split(path.sep).includes('node_modules')
      ? target
      : undefined;
  }

  private resolveReference(file: string, specifier: string): string | null {
    const target = path.resolve(path.dirname(file), specifier);
    return fs.existsSync(target) ? target : null;
  }

  /** The names next to `target` that a specifier resolving to it could resolve to instead. */
  private candidates(target: string): string[] {
    const dir = path.dirname(target);
    const base = path.basename(target);
    const stem = base.slice(0, base.length - path.extname(base).length);
    if (!this.listings.has(dir)) {
      let names: string[] = [];
      try {
        names = fs.readdirSync(dir);
      } catch {
        names = [];
      }
      this.listings.set(dir, names);
    }
    return this.listings
      .get(dir)!
      .filter(
        (name) =>
          name !== base &&
          (name === stem ||
            (name.startsWith(`${stem}.`) &&
              RESOLVED_EXTENSIONS.includes(name.slice(stem.length))))
      )
      .sort();
  }
}

function withShadows(shadows: string | undefined): { shadows?: string } {
  return shadows === undefined ? {} : { shadows };
}
