import fs from 'node:fs';
import micromatch from 'micromatch';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import type { Updates } from 'generaltranslation';
import {
  analyzeModuleSource,
  analyzeSvelteSource,
  type AnalyzeModuleSourceOptions,
} from './internal/source.js';
import type {
  SourceCodeContext,
  SvelteAnalysis,
  SvelteExtractionError,
  SvelteParse,
} from './internal/types.js';

const GT_SVELTE_PACKAGE = 'gt-svelte';

/** Source lines included around each site with `includeSourceCodeContext`. */
const SURROUNDING_LINE_COUNT = 5;

/** Default `.svelte` sources when the project does not configure `src`. */
export const DEFAULT_SVELTE_SRC_PATTERNS = [
  'src/**/*.svelte',
  'app/**/*.svelte',
  'components/**/*.svelte',
];

/**
 * Dependencies and SvelteKit's generated files, which globs skip. Explicitly
 * listed files are always extracted, and other directories, such as a
 * `dist` route, are matched like JavaScript and TypeScript sources.
 */
const IGNORED_PATTERNS = ['**/node_modules/**', '**/.svelte-kit/**'];

/** Extraction output shared with the host CLI. */
export type InlineExtractionOutput = {
  updates: Updates;
  errors: string[];
  warnings: string[];
};

/** Extractor for the host CLI's non-Svelte sources. */
export type PrimaryInlineExtractor = (
  filePatterns: string[] | undefined
) => Promise<InlineExtractionOutput>;

export type SvelteExtractionPlannerOptions = {
  /** Inline runtime selected by the host CLI. */
  library: string;
  /** Project root; `svelte/compiler` is resolved from here. */
  projectRoot: string;
  /** Explicit source patterns. `undefined` uses the defaults. */
  filePatterns?: string[];
  /** Include the source lines around each site in its metadata. */
  includeSourceCodeContext?: boolean;
};

export type SvelteProjectExtractionOptions = {
  /** Include the source lines around each site in its metadata. */
  includeSourceCodeContext?: boolean;
};

export type SvelteModuleExtractionOptions = SvelteProjectExtractionOptions &
  Pick<AnalyzeModuleSourceOptions, 'parse'> & {
    /** The module's path from the project root. */
    relativePath: string;
  };

export type SvelteExtractionPlan =
  | { readonly handled: false }
  | {
      readonly handled: true;
      run(options?: {
        extractPrimary?: PrimaryInlineExtractor;
      }): Promise<InlineExtractionOutput>;
    };

/**
 * Plans extraction for gt-svelte projects. Only an explicitly selected
 * `gt-svelte` runtime is handled; every other project is left untouched.
 */
export function planSvelteExtraction(
  options: SvelteExtractionPlannerOptions
): SvelteExtractionPlan {
  if (options.library !== GT_SVELTE_PACKAGE) return { handled: false };
  const projectRoot = path.resolve(options.projectRoot);
  return {
    handled: true,
    run: async ({ extractPrimary } = {}) => {
      const [primary, svelte] = await Promise.all([
        // Explicit patterns may match .svelte files the primary extractor
        // cannot parse, so exclude them from its share of the project.
        extractPrimary?.(
          options.filePatterns && [...options.filePatterns, '!**/*.svelte']
        ) ?? Promise.resolve({ updates: [], errors: [], warnings: [] }),
        extractFromSvelteProject(projectRoot, options.filePatterns, {
          includeSourceCodeContext: options.includeSourceCodeContext,
        }),
      ]);
      return {
        updates: mergeUpdates(primary.updates, svelte.updates),
        errors: [...primary.errors, ...svelte.errors],
        warnings: [...primary.warnings, ...svelte.warnings],
      };
    },
  };
}

/** Extracts every `<T>` and string call from a project's `.svelte` files. */
export async function extractFromSvelteProject(
  projectRoot: string,
  filePatterns?: string[],
  { includeSourceCodeContext = false }: SvelteProjectExtractionOptions = {}
): Promise<InlineExtractionOutput> {
  const output: InlineExtractionOutput = {
    updates: [],
    errors: [],
    warnings: [],
  };
  const files = await findSvelteFiles(projectRoot, filePatterns);
  if (files.length === 0) return output;

  const parse = await loadSvelteParse(projectRoot);
  for (const file of files) {
    const relativePath = path.relative(projectRoot, file);
    const source = await fs.promises.readFile(file, 'utf8');
    let analysis;
    try {
      analysis = analyzeSvelteSource(source, {
        parse,
        filename: file,
        ...(includeSourceCodeContext && {
          surroundingLineCount: SURROUNDING_LINE_COUNT,
        }),
      });
    } catch (error) {
      output.errors.push(`${relativePath}: ${String(error)}`);
      continue;
    }
    addAnalysis(output, relativePath, analysis);
  }
  output.updates = mergeUpdates([], output.updates);
  return output;
}

/**
 * Extracts every string call from a JavaScript or TypeScript module, which
 * the host CLI reads and parses.
 */
export function extractFromSvelteModule(
  source: string,
  {
    relativePath,
    parse,
    includeSourceCodeContext = false,
  }: SvelteModuleExtractionOptions
): InlineExtractionOutput {
  const output: InlineExtractionOutput = {
    updates: [],
    errors: [],
    warnings: [],
  };
  addAnalysis(
    output,
    relativePath,
    analyzeModuleSource(source, {
      parse,
      ...(includeSourceCodeContext && {
        surroundingLineCount: SURROUNDING_LINE_COUNT,
      }),
    })
  );
  return output;
}

function addAnalysis(
  output: InlineExtractionOutput,
  relativePath: string,
  analysis: SvelteAnalysis
): void {
  for (const error of analysis.errors) {
    output.errors.push(formatProblem(relativePath, error));
  }
  for (const warning of analysis.warnings) {
    output.warnings.push(formatProblem(relativePath, warning));
  }
  const sites = [
    ...analysis.translations.map((site) => ({ ...site, dataFormat: 'JSX' })),
    ...analysis.strings,
  ];
  for (const site of sites) {
    output.updates.push({
      dataFormat: site.dataFormat,
      source: site.source,
      metadata: {
        ...site.metadata,
        hash: site.hash,
        filePaths: [relativePath],
        ...(site.sourceCode && {
          sourceCode: { [relativePath]: [site.sourceCode] },
        }),
      },
    } as Updates[number]);
  }
}

function formatProblem(
  relativePath: string,
  { whatHappened, fix, location }: SvelteExtractionError
): string {
  const message = fix ? `${whatHappened}. ${fix}.` : `${whatHappened}.`;
  return `${relativePath} (${location.line}:${location.column + 1}): ${message}`;
}

type DirectoryCallback<T> = (
  error: NodeJS.ErrnoException | null,
  files: T[]
) => void;

function sourceFileSystem(
  cwd: string,
  root: string,
  patterns: string[],
  ignore: string[]
) {
  // Resolving from cwd would shorten a logical root like ../../packages to .. inside packages/web.
  const start = path.resolve(cwd, root);
  const logicalPath = (dir: string) => {
    const suffix = path.relative(start, dir).split(path.sep).join('/');
    if (!suffix) return root;
    return root === '.' ? suffix : `${root}/${suffix}`;
  };
  // Shortening a glob ending in a dynamic directory can make it match the parent too.
  const pruned = ignore
    .filter((glob) => glob.endsWith('/**/*'))
    .map((glob) => glob.slice(0, -5))
    .filter((prefix) => !micromatch.scan(path.posix.basename(prefix)).isGlob)
    .map((prefix) => micromatch.matcher(prefix));
  const directories = new Map<string, Promise<fs.Dirent[]>>();
  const paths = new Map<string, string>();
  const visits = new Map<
    string,
    { first: string; states?: Map<string, Set<string>> }
  >();
  let matchers: Array<(dir: string) => boolean> | undefined;
  // Only repeated targets need to distinguish paths with different remaining glob requirements.
  function state(dir: string) {
    if (!matchers) {
      const prefixes = new Map<string, boolean>();
      for (const glob of [...patterns, ...ignore]) {
        const dot = ignore.includes(glob);
        const branches: number[] = [];
        let prefix = '';
        for (let i = 0; i < glob.length; i++) {
          const char = glob.charAt(i);
          if (char === '\\') {
            prefix += glob.slice(i, i + 2);
            i++;
            continue;
          }
          if (char === '(') branches.push(prefix.length + 1);
          if (char === ')' && branches.length) {
            branches.pop();
            if (!branches.length) prefix = glob.slice(0, i);
          }
          const branch = branches.at(-1);
          if (char === '|' && branch !== undefined) {
            prefix = prefix.slice(0, branch);
            continue;
          }
          if (char === '/' && i)
            prefixes.set(prefix + ')'.repeat(branches.length), dot);
          prefix += char;
        }
        if (glob.endsWith('/**')) prefixes.set(glob, dot);
      }
      matchers = [...prefixes].map(([prefix, dot]) => {
        const matches = micromatch.matcher(prefix, { dot });
        return path.isAbsolute(prefix)
          ? (dir: string) => matches(dir.split(path.sep).join('/'))
          : (dir: string) => matches(logicalPath(dir));
      });
    }
    return matchers.map((matches) => Number(matches(dir))).join('');
  }

  let physicalCwd: string | undefined;
  function original(dir: string, target: string) {
    if (dir === target) return true;
    physicalCwd ??= fs.realpathSync.native(cwd);
    return path.relative(cwd, dir) === path.relative(physicalCwd, target);
  }

  function ancestors(dir: string) {
    const result = new Set<string>();
    let parent = path.dirname(dir);
    for (;;) {
      const target = paths.get(parent);
      if (!target) break;
      result.add(target);
      const next = path.dirname(parent);
      if (next === parent) break;
      parent = next;
    }
    return result;
  }

  function enter(dir: string, target: string) {
    const seen = visits.get(target);
    if (seen) {
      const blocked = ancestors(dir);
      if (blocked.has(target)) return false;
      seen.states ??= new Map([[state(seen.first), ancestors(seen.first)]]);
      const current = state(dir);
      const previous = seen.states.get(current);
      if (previous) {
        // A previously blocked ancestor may be reachable through this alias.
        const count = previous.size;
        for (const entry of previous)
          if (!blocked.has(entry)) previous.delete(entry);
        if (previous.size === count && !original(dir, target)) return false;
      } else {
        seen.states.set(current, blocked);
      }
    } else {
      visits.set(target, { first: dir });
    }
    paths.set(path.normalize(dir), target);
    return true;
  }
  function readdir(
    dir: string,
    ...args:
      | [DirectoryCallback<string>]
      | [{ withFileTypes: true }, DirectoryCallback<fs.Dirent>]
  ) {
    const callback = args.length === 2 ? args[1] : args[0];
    if (pruned.length) {
      const relative = logicalPath(dir);
      if (pruned.some((matches) => matches(relative)))
        return callback(null, []);
    }
    fs.realpath.native(dir, (error, target) => {
      if (error) return callback(error, []);
      if (!enter(dir, target)) return callback(null, []);
      let listing = directories.get(target);
      if (!listing) {
        listing = fs.promises.readdir(dir, { withFileTypes: true });
        directories.set(target, listing);
      }
      void listing.then(
        (entries) => {
          if (args.length === 2) args[1](null, entries);
          else
            args[0](
              null,
              entries.map((entry) => entry.name)
            );
        },
        (error: NodeJS.ErrnoException) => callback(error, [])
      );
    });
  }
  return { readdir, paths, original };
}

async function findSvelteFiles(
  projectRoot: string,
  filePatterns: string[] | undefined
): Promise<string[]> {
  const { default: fg } = await import('fast-glob');
  const patterns = filePatterns ?? DEFAULT_SVELTE_SRC_PATTERNS;
  const normalize = (pattern: string) =>
    pattern.replace(/(?<=^!?|\/)\.\/(?=.)/g, '');
  const listed = new Set(
    patterns.filter((pattern) => !fg.isDynamicPattern(pattern)).map(normalize)
  );
  const tasks = fg.generateTasks(patterns);
  const matches = await Promise.all(
    tasks.flatMap(({ base, positive, negative, dynamic }) => {
      const groups = new Map<string, string[]>();
      for (const raw of positive) {
        const pattern = normalize(raw);
        if (
          !dynamic &&
          !listed.has(pattern) &&
          micromatch.isMatch(
            pattern.replace(/^(?:\.\.\/)+/, ''),
            IGNORED_PATTERNS,
            { dot: true }
          )
        )
          continue;
        const root = !dynamic
          ? path.posix.dirname(pattern)
          : base === '.' && positive.length > 1
            ? (fg.generateTasks(pattern)[0]?.base ?? base)
            : normalize(base);
        const group = groups.get(root);
        if (group) group.push(pattern);
        else groups.set(root, [pattern]);
      }
      return [...groups].map(async ([root, group]) => {
        const parts = root.split('/');
        const parent = parts.slice(0, parts.lastIndexOf('..') + 1).join('/');
        const excludes = dynamic
          ? [...negative, ...IGNORED_PATTERNS]
          : [...negative];
        if (!group.some((p) => /(^|[/(|])\.[^./]/.test(p) || p.includes('[.]')))
          excludes.push('**/.*/**');
        const ignore = excludes.flatMap((pattern) => {
          const glob = normalize(pattern);
          return parent && (glob === '**' || glob.startsWith('**/'))
            ? [glob, `${parent}/${glob}`]
            : [glob];
        });

        const { readdir, paths, original } = sourceFileSystem(
          projectRoot,
          root,
          group,
          ignore
        );
        const files = await fg(group, {
          cwd: projectRoot,
          // Visit equivalent aliases in directory order, independent of realpath callback timing.
          concurrency: 1,
          absolute: true,
          onlyFiles: true,
          ignore,
          fs: { readdir },
        });
        return { files, paths, original };
      });
    })
  );
  const selected = new Map<string, string>();
  for (const { files, paths, original } of matches) {
    for (const file of files) {
      if (!file.endsWith('.svelte')) continue;
      const normalized = path.normalize(file);
      const dir = path.dirname(normalized);
      let target = paths.get(dir);
      // Explicit files bypass fast-glob's directory walk.
      if (!target) {
        target = await fs.promises.realpath(dir);
        paths.set(dir, target);
      }
      const key = path.join(target, path.basename(file));
      const prior = selected.get(key);
      if (
        !prior ||
        original(dir, target) ||
        (file < prior && !original(path.dirname(prior), target))
      )
        selected.set(key, file);
    }
  }
  return [...selected.values()].sort();
}

/** Loads `parse` from the project's own Svelte compiler. */
async function loadSvelteParse(projectRoot: string): Promise<SvelteParse> {
  let compilerPath: string;
  try {
    compilerPath = createRequire(
      path.join(projectRoot, 'package.json')
    ).resolve('svelte/compiler');
  } catch {
    compilerPath = createRequire(import.meta.url).resolve('svelte/compiler');
  }
  // The `require` condition resolves Svelte's CommonJS build, whose exports
  // arrive on `default` when imported from ESM.
  const compiler = (await import(pathToFileURL(compilerPath).href)) as {
    parse?: SvelteParse;
    default?: { parse?: SvelteParse };
  };
  const parse = compiler.parse ?? compiler.default?.parse;
  if (!parse) {
    throw new Error(
      createDiagnosticMessage({
        source: '@generaltranslation/svelte-extractor',
        severity: 'Error',
        whatHappened: 'Could not load parse() from svelte/compiler',
        fix: 'Install svelte 5 in the project',
        details: compilerPath,
      })
    );
  }
  return parse;
}

/** Merges duplicate hashes, combining their file paths and source code. */
function mergeUpdates(primary: Updates, incoming: Updates): Updates {
  const updates = [...primary];
  const byHash = new Map<string, { index: number; update: Updates[number] }>();
  updates.forEach((update, index) => {
    if (update.metadata.hash)
      byHash.set(update.metadata.hash, { index, update });
  });
  for (const update of incoming) {
    const hash = update.metadata.hash;
    const entry = hash ? byHash.get(hash) : undefined;
    if (entry === undefined) {
      if (hash) byHash.set(hash, { index: updates.length, update });
      updates.push(update);
      continue;
    }
    const existing = entry.update;
    const filePaths = [
      ...new Set([
        ...(existing.metadata.filePaths ?? []),
        ...(update.metadata.filePaths ?? []),
      ]),
    ];
    const sourceCode = mergeSourceCode(
      existing.metadata.sourceCode as SourceCodeMap | undefined,
      update.metadata.sourceCode as SourceCodeMap | undefined
    );
    entry.update = {
      ...existing,
      metadata: {
        ...existing.metadata,
        filePaths,
        ...(sourceCode && { sourceCode }),
      },
    };
    updates[entry.index] = entry.update;
  }
  return updates;
}

type SourceCodeMap = Record<string, SourceCodeContext[]>;

function mergeSourceCode(
  left: SourceCodeMap | undefined,
  right: SourceCodeMap | undefined
): SourceCodeMap | undefined {
  if (!left || !right) return left ?? right;
  const merged: SourceCodeMap = { ...left };
  for (const [file, entries] of Object.entries(right)) {
    merged[file] = [...(merged[file] ?? []), ...entries];
  }
  return merged;
}
