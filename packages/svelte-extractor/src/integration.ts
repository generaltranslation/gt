import fs from 'node:fs';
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

// A globstar skips hidden segments, so an ignore pattern alone can still walk .cache/node_modules.
function readSourceDirectory(
  dir: string,
  ...args:
    | [DirectoryCallback<string>]
    | [{ withFileTypes: true }, DirectoryCallback<fs.Dirent>]
) {
  fs.readdir(dir, { withFileTypes: true }, (error, entries) => {
    const sources = error
      ? []
      : entries.filter((entry) => entry.name !== 'node_modules');
    if (args.length === 2) {
      args[1](error, sources);
    } else {
      const names = sources.map((entry) => entry.name);
      args[0](error, names);
    }
  });
}

async function findSvelteFiles(
  projectRoot: string,
  filePatterns: string[] | undefined
): Promise<string[]> {
  const { default: fg } = await import('fast-glob');
  const patterns = filePatterns ?? DEFAULT_SVELTE_SRC_PATTERNS;
  const options = { cwd: projectRoot, absolute: true, onlyFiles: true };
  const tasks = fg.generateTasks(patterns);
  const globs: string[] = [];
  const listed: string[] = [];
  const parents = new Set<string>();
  for (const task of tasks) {
    for (const pattern of task.positive) {
      (task.dynamic ? globs : listed).push(pattern);
      const parent = pattern.match(/^(?:\.\/)?((?:\.\.\/)+)/)?.[1];
      if (parent) parents.add(parent);
    }
  }

  // A globstar cannot span the leading .. segments of a parent workspace.
  function atEachDepth(exclusions: string[]) {
    const recursive = exclusions.filter(
      (p) => p === '**' || p.startsWith('**/')
    );
    return [
      ...exclusions,
      ...[...parents].flatMap((parent) => recursive.map((p) => parent + p)),
    ];
  }
  const excluded = atEachDepth(tasks[0]?.negative ?? []);
  const [matched, listedFiles] = await Promise.all([
    fg(globs, {
      ...options,
      ignore: [...atEachDepth(IGNORED_PATTERNS), ...excluded],
      fs: { readdir: readSourceDirectory },
    }),
    listed.length > 0 ? fg(listed, { ...options, ignore: excluded }) : [],
  ]);
  return [...new Set([...matched, ...listedFiles])]
    .filter((file) => file.endsWith('.svelte'))
    .sort();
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
