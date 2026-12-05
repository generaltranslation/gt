import fs from 'node:fs';
import { Updates } from '../../types/index.js';

import { parse } from '@babel/parser';
import { parseTranslationComponent } from '../jsx/utils/jsxParsing/parseJsx.js';
import { parseStrings } from '../jsx/utils/parseStringFunction.js';
import type {
  ParsingConfigOptions,
  GTParsingFlags,
} from '../../types/parsing.js';
import { resolveAutoderive } from '../../types/parsing.js';
import {
  getPathsAndAliases,
  hasTranslationEntryPoints,
  mayHaveTranslationEntryPoints,
} from '../jsx/utils/getPathsAndAliases.js';
import {
  GTLibrary,
  GT_LIBRARIES_UPSTREAM,
  REACT_LIBRARIES,
  ReactLibrary,
} from '../../types/libraries.js';
import {
  ensureTAndVarImported,
  autoInsertJsxComponents,
} from '../jsx/utils/jsxParsing/autoInsertion.js';
import { INTERNAL_TRANSLATION_COMPONENT } from '../jsx/utils/constants.js';
import traverseModule from '@babel/traverse';
const traverse = traverseModule.default || traverseModule;

export type ScanContext = {
  pkg: GTLibrary;
  parsingFlags: GTParsingFlags;
  parsingOptions: ParsingConfigOptions;
};

export type ScanResult = {
  updates: Updates;
  errors: string[];
  warnings: string[];
  /** Deprecated $-prefixed <T> prop occurrences, consolidated into one warning by the caller. */
  sugarPropLocations: string[];
  /** Messages for files that could not be parsed, logged by the caller. */
  parseErrors: string[];
};

/**
 * Extracts inline translatable content from `files`, in order. It holds no
 * state between calls besides caches, so it runs the same in a worker thread.
 */
export function scanFiles(
  files: readonly string[],
  { pkg, parsingFlags, parsingOptions }: ScanContext
): ScanResult {
  const updates: Updates = [];
  const errors: string[] = [];
  const warnings: Set<string> = new Set();
  const sugarPropLocations: string[] = [];
  const parseErrors: string[] = [];

  const pkgs = GT_LIBRARIES_UPSTREAM[pkg];

  const autoderive = resolveAutoderive(parsingFlags.autoderive);

  const ignoreGlobalTaggedTemplates = false;

  // Auto JSX injection extracts from files that reference no GT package.
  const skipUnrelatedFiles = !parsingFlags.enableAutoJsxInjection;

  for (const file of files) {
    const code = fs.readFileSync(file, 'utf8');
    if (
      skipUnrelatedFiles &&
      !mayHaveTranslationEntryPoints(code, pkgs, !ignoreGlobalTaggedTemplates)
    ) {
      continue;
    }
    let ast;
    try {
      ast = parse(code, {
        sourceType: 'module',
        plugins: ['jsx', 'typescript'],
      });
    } catch (error) {
      parseErrors.push(`Error parsing file ${file}: ${error}`);
      continue;
    }

    if (skipUnrelatedFiles && !hasTranslationEntryPoints(ast, pkgs)) continue;

    // First pass: collect imports and process translation functions
    const { importAliases, inlineTranslationPaths, translationComponentPaths } =
      getPathsAndAliases(ast, pkgs);

    // Process translation functions asynchronously
    for (const {
      localName: name,
      originalName,
      path,
    } of inlineTranslationPaths) {
      parseStrings(
        name,
        originalName,
        path,
        {
          parsingOptions,
          file,
          ignoreInlineMetadata: false,
          ignoreDynamicContent: false,
          ignoreInvalidIcu: false,
          ignoreInlineListContent: false,
          includeSourceCodeContext: parsingFlags.includeSourceCodeContext,
          ignoreTaggedTemplates: false,
          ignoreGlobalTaggedTemplates,
          // User configurable, otherwise default to AUTO
          autoderiveMethod: autoderive.strings ? 'AUTO' : 'DISABLED',
        },
        { updates, errors, warnings }
      );
    }

    // Parse <T> components — PASS 1: user-written T
    if (REACT_LIBRARIES.includes(pkg as ReactLibrary)) {
      for (const {
        localName,
        path,
        originalName,
      } of translationComponentPaths) {
        // The compiler's insertion pass wraps the children of <GT.T> like any element's
        if (parsingFlags.enableAutoJsxInjection && localName.includes('.')) {
          continue;
        }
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
            autoderive: autoderive.jsx,
          },
          output: {
            errors,
            warnings,
            unwrappedExpressions: [],
            sugarPropLocations,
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
        ensureTAndVarImported(
          ast,
          importAliases,
          parsingFlags.legacyGtReactImportSource
        );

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
            originalName: localName,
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
              autoderive: autoderive.jsx,
            },
            output: {
              errors,
              warnings,
              unwrappedExpressions: [],
            },
          });
        }
      }
    }
  }

  return {
    updates,
    errors,
    warnings: [...warnings],
    sugarPropLocations,
    parseErrors,
  };
}
