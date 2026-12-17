import { stripVTControlCharacters } from 'node:util';
import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';
import { isJSXAttribute, isJSXIdentifier, type Node } from '@babel/types';
import type { Updates } from 'generaltranslation';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { readSourceFile } from '../../react/jsx/utils/crossFileReads.js';
import { getPathsAndAliases } from '../../react/jsx/utils/getPathsAndAliases.js';
import { parseTranslationComponent } from '../../react/jsx/utils/jsxParsing/parseJsx.js';
import { takeUnreadFiles } from '../../react/jsx/utils/memoizedReads.js';
import { getSourceParserPlugins } from '../../react/jsx/utils/sourceParserPlugins.js';
import { createHelperFollower } from '../../react/jsx/utils/stringParsing/extractMessageTrees/followHelpers.js';
import { extractMessageTrees } from '../../react/jsx/utils/stringParsing/extractMessageTrees/index.js';
import { resetScan, yieldToEventLoop } from '../../react/parse/scanFiles.js';
import { NODE_LIBRARIES, REACT_LIBRARIES } from '../../types/libraries.js';
import type {
  ParsingConfigOptions,
  ResolvedGTParsingFlags,
} from '../../types/parsing.js';
import { hashUpdate } from '../postProcess.js';
import { restoreCompiledJsx } from './compiled.js';
import { createResolution } from './resolution.js';
import type { SiteResult, SourceSite } from './types.js';

const traverse = traverseModule.default || traverseModule;

export async function extractSites(
  files: string[],
  parsingOptions: ParsingConfigOptions,
  parsingFlags: ResolvedGTParsingFlags
): Promise<Map<string, SiteResult>> {
  resetScan();
  takeUnreadFiles();
  const resolve = createResolution(files, parsingOptions);
  const results = new Map<string, SiteResult>();
  const bySpan = new Map<string, SourceSite>();
  const pkgs = [...REACT_LIBRARIES, ...NODE_LIBRARIES];
  const skippedFiles: string[] = [];
  const follower = createHelperFollower(parsingOptions, skippedFiles);
  follower.normalizeImports = resolve.helperImports;
  const jsxOptions = { ...parsingOptions, manifestHelpers: follower };

  function result(file: string): SiteResult {
    let entry = results.get(file);
    if (!entry) {
      entry = { sites: [], diagnostics: [] };
      results.set(file, entry);
    }
    return entry;
  }

  // A helper can receive several configured tags from different files at the same expression.
  function record(
    file: string,
    node: Node,
    updates: Updates,
    isMsg: boolean,
    jsxChild = false,
    complete = true
  ) {
    const { start, end } = node;
    const entry = result(file);
    if (start == null || end == null) {
      entry.diagnostics.push({
        code: 'missing-span',
        message: createDiagnosticMessage({
          whatHappened: 'A translation has no source location',
        }),
      });
      return;
    }
    const key = `${file}\0${start}:${end}`;
    const kind = isMsg ? 'deferred' : updates.length ? 'direct' : 'unknown';
    let site = bySpan.get(key);
    if (!site) {
      site = {
        start,
        end,
        kind,
        hashes: [],
        ...(jsxChild && { jsxChild: true }),
      };
      bySpan.set(key, site);
      entry.sites.push(site);
    } else if (site.kind !== kind) {
      site.kind = 'unknown';
    }
    site.hashes = [
      ...new Set([...site.hashes, ...updates.map(hashUpdate)]),
    ].sort();
    if (!updates.length || !complete) {
      entry.diagnostics.push({
        code: 'unresolved-reader',
        message: createDiagnosticMessage({
          whatHappened:
            'The complete set of translation hashes could not be determined',
        }),
        start,
        end,
      });
    }
  }

  for (const file of files) {
    const { diagnostics } = result(file);
    if (parsingFlags.enableAutoJsxInjection) {
      diagnostics.push({
        code: 'unsupported-auto-jsx',
        message: createDiagnosticMessage({
          whatHappened:
            'Automatically inserted JSX translations have no source spans',
        }),
      });
    }
    let source;
    try {
      source = readSourceFile(file);
    } catch {
      diagnostics.push({
        code: 'read-error',
        message: createDiagnosticMessage({
          whatHappened: 'Could not read the source file',
        }),
      });
      continue;
    }
    let ast;
    try {
      ast = parse(source, {
        sourceType: 'module',
        plugins: getSourceParserPlugins(file),
      });
    } catch (error) {
      const start =
        error instanceof Error &&
        'pos' in error &&
        typeof error.pos === 'number'
          ? error.pos
          : undefined;
      diagnostics.push({
        code: 'parse-error',
        message: createDiagnosticMessage({
          whatHappened: 'Could not parse the source file',
        }),
        ...(start !== undefined && { start, end: start }),
      });
      continue;
    }
    await yieldToEventLoop();
    traverse.cache.clear();
    follower.programs.clear();
    follower.pending.length = 0;
    skippedFiles.length = 0;
    const errors: string[] = [];
    const warnings = new Set<string>();
    const updates: Updates = [];
    try {
      diagnostics.push(...resolve(file, ast));
      let paths = getPathsAndAliases(ast, pkgs);
      if (restoreCompiledJsx(paths.translationComponentPaths, diagnostics)) {
        traverse.cache.clear();
        paths = getPathsAndAliases(ast, pkgs);
      }
      const { importAliases, translationComponentPaths } = paths;
      await extractMessageTrees(
        ast,
        pkgs,
        { file },
        { updates, errors, warnings, onMessage: record },
        follower
      );
      for (const component of translationComponentPaths) {
        parseTranslationComponent({
          ...component,
          updates,
          config: {
            file,
            pkgs,
            importAliases,
            parsingOptions: jsxOptions,
            autoderive: parsingFlags.autoderive,
          },
          output: {
            errors,
            warnings,
            skippedFiles,
            unwrappedExpressions: [],
            onComponent(path, variants, complete) {
              record(
                file,
                path.node,
                variants,
                false,
                path.parentPath.isJSXElement() ||
                  path.parentPath.isJSXFragment() ||
                  path.parentPath.isJSXAttribute(),
                complete &&
                  !path.node.openingElement.attributes.some(
                    (attr) =>
                      isJSXAttribute(attr) &&
                      isJSXIdentifier(attr.name, { name: '_hash' })
                  )
              );
            },
          },
        });
      }
    } catch {
      diagnostics.push({
        code: 'extraction-error',
        message: createDiagnosticMessage({
          whatHappened:
            'Could not finish extracting translations from the source file',
        }),
      });
    }
    for (const message of new Set([...errors, ...warnings])) {
      diagnostics.push({
        code: 'extraction-warning',
        message: stripVTControlCharacters(message),
      });
    }
    for (const skipped of new Set([...skippedFiles, ...takeUnreadFiles()])) {
      diagnostics.push({
        code: 'missing-dependency',
        message: createDiagnosticMessage({
          whatHappened: 'Could not read a translation dependency',
          details: skipped,
        }),
      });
    }
  }
  resolve.finish(results);
  for (const { sites } of results.values()) {
    sites.sort((a, b) => a.start - b.start || a.end - b.end);
  }
  return results;
}
