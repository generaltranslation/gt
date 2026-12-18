import type { ExtractionResult } from './types/types.js';
import {
  clearIncompleteFiles,
  getParser,
  markIncomplete,
  parsePython,
} from './parser/parser.js';
import { clearFunctionCache } from './extract/resolveFunctionVariants.js';
import { clearResolveCache } from './extract/resolveImport.js';
import { extractImports } from './extract/extractImports.js';
import { extractCalls } from './extract/extractCalls.js';

export type { ExtractionResult, ExtractionMetadata } from './types/types.js';
export type { ImportAlias } from './extract/extractImports.js';
export { getIncompleteFiles } from './parser/parser.js';

/**
 * Starts a scan of a project: forgets what earlier calls of
 * `extractFromPythonSource()` read from other modules, and the files they found
 * incomplete, so that a file changed since is read again.
 */
export function startExtraction(): void {
  clearFunctionCache();
  clearResolveCache();
  clearIncompleteFiles();
}

export async function extractFromPythonSource(
  sourceCode: string,
  filePath: string
): Promise<{
  results: ExtractionResult[];
  errors: string[];
  warnings: string[];
}> {
  try {
    await getParser();
  } catch (error) {
    markIncomplete(filePath);
    return {
      results: [],
      errors: [],
      warnings: [
        `${filePath}: Failed to initialize Python parser; skipping Python extraction. ${formatError(error)}`,
      ],
    };
  }

  const tree = await parsePython(sourceCode, filePath);
  if (!tree) {
    return {
      results: [],
      errors: [`Failed to parse ${filePath}`],
      warnings: [],
    };
  }

  // Step 1: Extract GT imports
  const imports = extractImports(tree.rootNode);
  if (imports.length === 0) {
    return {
      results: [],
      errors: [],
      warnings: [],
    };
  }

  // Step 2: Extract translation calls
  const { calls, errors, warnings } = await extractCalls(
    tree.rootNode,
    imports,
    filePath
  );

  // Step 3: Map to ExtractionResult
  const results: ExtractionResult[] = calls.map((call) => ({
    dataFormat: 'ICU' as const,
    source: call.source,
    metadata: {
      ...(call.id && { id: call.id }),
      ...(call.context && { context: call.context }),
      ...(call.maxChars != null && { maxChars: call.maxChars }),
      ...(call.staticId && { staticId: call.staticId }),
      filePaths: [filePath],
    },
  }));

  return {
    results,
    errors: prefixErrors(errors, filePath),
    warnings: prefixErrors(warnings, filePath),
  };
}

function prefixErrors(messages: string[], filePath: string): string[] {
  return messages.map((msg) => `${filePath}: ${msg}`);
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
