import nodePath from 'node:path';
import { Updates } from 'generaltranslation';
import { extractFromSvelteModule } from '@generaltranslation/svelte-extractor/integration';

import { parse } from '@babel/parser';
import {
  parseTranslationComponent,
  resetScanCaches,
} from '../jsx/utils/jsxParsing/parseJsx.js';
import type {
  ParsingConfigOptions,
  ResolvedGTParsingFlags,
} from '../../types/parsing.js';
import {
  getPathsAndAliases,
  hasTranslationEntryPoints,
  mayHaveTranslationEntryPoints,
} from '../jsx/utils/getPathsAndAliases.js';
import { getSourceParserPlugins } from '../jsx/utils/sourceParserPlugins.js';
import { takeUnreadFiles } from '../jsx/utils/memoizedReads.js';
import { extractMessageTrees } from '../jsx/utils/stringParsing/extractMessageTrees/index.js';
import {
  createHelperFollower,
  type HelperFollower,
} from '../jsx/utils/stringParsing/extractMessageTrees/followHelpers.js';
import type { ParsingConfig } from '../jsx/utils/stringParsing/types.js';
import {
  GTLibrary,
  GT_LIBRARIES_UPSTREAM,
  Libraries,
  REACT_LIBRARIES,
  ReactLibrary,
} from '../../types/libraries.js';
import {
  ensureTAndVarImported,
  autoInsertJsxComponents,
} from '../jsx/utils/jsxParsing/autoInsertion.js';
import { INTERNAL_TRANSLATION_COMPONENT } from '../jsx/utils/constants.js';
import { resetTypeCheckers } from '../jsx/utils/typeChecker.js';
import {
  readSourceFile,
  takeCrossFileRead,
  takeFileReads,
  traceReads,
  type FileReads,
} from '../jsx/utils/crossFileReads.js';
import {
  importSpecifiers,
  type ImportSpecifiers,
} from '../../extraction/cache/importSpecifiers.js';
import { sourceParseErrorSync } from '../../console/index.js';
import traverseModule from '@babel/traverse';
const traverse = traverseModule.default || traverseModule;

export type ScanContext = {
  pkg: GTLibrary;
  /** As in `gt validate`: a message that cannot be extracted, or a file that cannot be parsed, is an error. */
  validate: boolean;
  parsingFlags: ResolvedGTParsingFlags;
  parsingOptions: ParsingConfigOptions;
  /** Gives each file the result it has when scanned alone, which the extraction cache keeps. */
  isolated?: boolean;
  /** Records what each file's scan read, which the extraction cache keys its result by. */
  traceReads?: boolean;
  trackMsg?: boolean;
};

export type ScanResult = {
  updates: Updates;
  /** Positions of msg declarations before updates from different tags are merged by hash. */
  msgIndices?: number[];
  errors: string[];
  warnings: string[];
  /** Files that could not be parsed, or that a function could not be read from: their messages are missing from the updates. */
  skippedFiles: string[];
  /** Messages for files that could not be parsed, logged by the caller. */
  parseErrors: string[];
  /** Whether the scan read another file or a type, so its result depends on the files the scanned ones import. */
  crossFile: boolean;
  /** With `traceReads`: what this thread read since its last result. */
  reads?: FileReads;
  /** With `traceReads`: what each scanned file imports, by file. */
  imports?: Record<string, ImportSpecifiers>;
};

/** The functions this thread has followed a tag into since the scan started. */
let helperFollower: HelperFollower | undefined;

/** Starts a new scan in this thread: files are read as they are now. */
export function resetScan(): void {
  resetTypeCheckers();
  resetScanCaches();
  helperFollower = undefined;
}

/** Lets what waits on the event loop run, the caller's timers and I/O and V8's garbage collection tasks: a scan seldom waits for anything. */
export const yieldToEventLoop = () =>
  new Promise<void>((resolve) => setImmediate(resolve));

/**
 * Extracts inline translatable content from `files`, in order. Between the
 * calls of a scan it keeps only caches and the functions it has followed a
 * tag into, so it runs the same in a worker thread.
 */
export async function scanFiles(
  files: readonly string[],
  {
    pkg,
    validate,
    parsingFlags,
    parsingOptions,
    isolated,
    traceReads: tracing,
    trackMsg,
  }: ScanContext
): Promise<ScanResult> {
  const updates: Updates = [];
  const msgIndices: number[] | undefined = trackMsg ? [] : undefined;
  const errors: string[] = [];
  const warnings: Set<string> = new Set();
  const skippedFiles: string[] = [];
  const parseErrors: string[] = [];
  const imports: Record<string, ImportSpecifiers> = {};
  let crossFile = false;

  const pkgs = GT_LIBRARIES_UPSTREAM[pkg];
  helperFollower ??= createHelperFollower(parsingOptions, skippedFiles);
  helperFollower.skippedFiles = skippedFiles;
  // A scan that threw, as a thread's does where a message needs a type, did not finish its queue.
  helperFollower.pending.length = 0;
  takeUnreadFiles();
  traceReads(!!tracing);

  // Auto JSX injection extracts from files that reference no GT package.
  const skipUnrelatedFiles = !parsingFlags.enableAutoJsxInjection;

  for (const file of files) {
    takeCrossFileRead();
    if (isolated) helperFollower.followed.clear();
    const code = readSourceFile(file);
    // Such a file holds no message. A file that reads a derived value from it names it as skipped.
    if (skipUnrelatedFiles && !mayHaveTranslationEntryPoints(code, pkgs)) {
      continue;
    }
    // Babel keeps every path and scope in two module-wide WeakMaps, and V8 can keep the dead entries of one that grows while it marks.
    traverse.cache.clear();
    // A program kept past the clear gets its scopes built again, and each use of a tag in them is then found twice.
    helperFollower.programs.clear();
    // V8 ends a garbage collection cycle from an event loop task, and here the previous file's tree is unreachable.
    await yieldToEventLoop();
    let ast;
    let pathsAndAliases;
    try {
      ast = parse(code, {
        sourceType: 'module',
        plugins: getSourceParserPlugins(file),
      });
      if (skipUnrelatedFiles && !hasTranslationEntryPoints(ast, pkgs)) continue;
      // First pass: collect imports and process translation functions. Babel
      // can parse some files whose scopes it cannot build.
      pathsAndAliases = getPathsAndAliases(ast, pkgs);
    } catch (error) {
      (validate ? errors : parseErrors).push(sourceParseErrorSync(file, error));
      skippedFiles.push(file);
      continue;
    }
    const { importAliases, translationComponentPaths } = pathsAndAliases;
    if (tracing) imports[file] = importSpecifiers(ast);

    const stringParsingConfig: ParsingConfig = {
      file,
      includeSourceCodeContext: parsingFlags.includeSourceCodeContext,
      skippedMessagesAreErrors: validate,
    };

    // Tagged-template messages, extracted as message trees
    await extractMessageTrees(
      ast,
      pkgs,
      stringParsingConfig,
      { updates, errors, warnings },
      helperFollower,
      msgIndices
    );

    // gt-svelte's string API. Its extractor reads ESTree, as in a .svelte file's scripts
    if (pkg === Libraries.GT_SVELTE) {
      const strings = extractFromSvelteModule(code, {
        relativePath: nodePath.relative(process.cwd(), file),
        parse: (source) =>
          parse(source, {
            sourceType: 'module',
            plugins: ['estree', ...getSourceParserPlugins(file)],
          }).program,
        includeSourceCodeContext: parsingFlags.includeSourceCodeContext,
      });
      updates.push(...strings.updates);
      errors.push(...strings.errors);
      for (const warning of strings.warnings) warnings.add(warning);
    }

    // Parse <T> components — PASS 1: user-written T
    if (REACT_LIBRARIES.includes(pkg as ReactLibrary)) {
      for (const {
        localName,
        originalName,
        path,
      } of translationComponentPaths) {
        parseTranslationComponent({
          originalName,
          localName,
          path,
          updates,
          config: {
            importAliases,
            parsingOptions,
            pkgs,
            file,
            includeSourceCodeContext: parsingFlags.includeSourceCodeContext,
            autoderive: parsingFlags.autoderive,
          },
          output: {
            errors,
            warnings,
            unwrappedExpressions: [],
            skippedFiles,
          },
        });
      }

      // PASS 2: Auto-inject GtInternalTranslateJsx and GtInternalVar and extract (flag-gated)
      if (parsingFlags.enableAutoJsxInjection) {
        // Add translation component names to importAliases so autoInsertJsxComponents
        // recognizes user T as hands-off (getPathsAndAliases separates them out)
        for (const { localName, originalName } of translationComponentPaths) {
          importAliases[localName] = originalName;
        }

        // Ensure GtInternalTranslateJsx and GtInternalVar are imported in the AST
        ensureTAndVarImported(ast, importAliases);

        // Insert T/Var into the AST
        autoInsertJsxComponents(ast, importAliases);

        // Refresh scope to pick up new T references
        traverse(ast, {
          Program(programPath) {
            programPath.scope.crawl();
          },
        });

        // Re-collect with updated AST
        const refreshed = getPathsAndAliases(ast, pkgs);

        // Add translation component names to refreshed aliases so parseJsx
        // can recognize GtInternalTranslateJsx inside Derive for transparent unwrap
        for (const {
          localName: tLocalName,
          originalName: tOrigName,
        } of refreshed.translationComponentPaths) {
          refreshed.importAliases[tLocalName] = tOrigName;
        }

        // Extract only from auto-injected GtInternalTranslateJsx — never re-extract user T
        for (const {
          localName,
          path,
          originalName,
        } of refreshed.translationComponentPaths) {
          if (originalName !== INTERNAL_TRANSLATION_COMPONENT) continue;
          parseTranslationComponent({
            originalName,
            localName,
            path,
            updates,
            config: {
              importAliases: refreshed.importAliases,
              parsingOptions,
              pkgs,
              file,
              includeSourceCodeContext: parsingFlags.includeSourceCodeContext,
              enableAutoJsxInjection: true,
              autoderive: parsingFlags.autoderive,
            },
            output: {
              errors,
              warnings,
              unwrappedExpressions: [],
              skippedFiles,
            },
          });
        }
      }
    }
    skippedFiles.push(...takeUnreadFiles());
    if (takeCrossFileRead()) crossFile = true;
  }

  return {
    updates,
    ...(msgIndices?.length && { msgIndices }),
    errors,
    warnings: [...warnings],
    skippedFiles,
    parseErrors,
    crossFile,
    ...(tracing && { reads: takeFileReads(), imports }),
  };
}
