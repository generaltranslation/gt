import { Parser, Language } from 'web-tree-sitter';
import { createRequire } from 'module';

let parserPromise: Promise<Parser> | null = null;
// Kept between files, as the functions read from other modules are: one of those is parsed once, for every file that imports it.
const incompleteFiles = new Set<string>();

/**
 * Parses a Python file. The parser recovers from a syntax error and reads on,
 * so the calls it could not make out are silently absent: such a file is
 * remembered as incomplete.
 */
export async function parsePython(source: string, filePath: string) {
  const tree = (await getParser()).parse(source);
  if (!tree || tree.rootNode.hasError) markIncomplete(filePath);
  return tree;
}

export function markIncomplete(filePath: string): void {
  incompleteFiles.add(filePath);
}

/**
 * The files with a syntax error, among those parsed since `startExtraction()`:
 * the ones given to `extractFromPythonSource()` and the modules read for them.
 * Calls may be missing from what was extracted from them.
 */
export function getIncompleteFiles(): string[] {
  return Array.from(incompleteFiles);
}

export function clearIncompleteFiles(): void {
  incompleteFiles.clear();
}
const require = createRequire(import.meta.url);
const isBun = typeof process !== 'undefined' && !!process.versions.bun;

/**
 * Lazily initializes and returns a singleton tree-sitter Parser
 * configured for Python.
 */
export function getParser(): Promise<Parser> {
  if (!parserPromise) {
    parserPromise = initParser();
  }
  return parserPromise;
}

/** @internal Exported for tests. */
export async function disposeParser(): Promise<void> {
  const parser = parserPromise;
  parserPromise = null;

  if (!parser) {
    return;
  }

  try {
    (await parser).delete();
  } catch {
    // Failed initialization leaves no parser instance to free.
  }
}

async function initParser(): Promise<Parser> {
  const parserWasmPath = await resolveWasmPath(
    'web-tree-sitter/web-tree-sitter.wasm'
  );

  await Parser.init({
    locateFile(path: string) {
      if (path === 'web-tree-sitter.wasm') {
        return parserWasmPath;
      }
      return path;
    },
  });
  const parser = new Parser();

  const wasmPath = await resolveWasmPath(
    '@generaltranslation/python-extractor/tree-sitter-python.wasm'
  );
  const Python = await Language.load(wasmPath);
  parser.setLanguage(Python);

  return parser;
}

async function resolveWasmPath(specifier: string): Promise<string> {
  if (!isBun) {
    return require.resolve(specifier);
  }

  switch (specifier) {
    case 'web-tree-sitter/web-tree-sitter.wasm':
      return (await import('web-tree-sitter/web-tree-sitter.wasm')).default;
    case '@generaltranslation/python-extractor/tree-sitter-python.wasm':
      return (
        await import('@generaltranslation/python-extractor/tree-sitter-python.wasm')
      ).default;
    default:
      throw new Error(`Unknown WASM specifier for Bun: ${specifier}`);
  }
}
