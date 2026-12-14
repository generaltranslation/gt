import assert from 'node:assert/strict';
import { relative, resolve } from 'node:path';
import ts from 'typescript';
import { visit } from 'unist-util-visit';
import { coreRoot, sdkPages } from './sdk-pages.ts';

// Virtual ESM files inside Core resolve package self-imports through its public exports.
const examples = new Map<string, { source: string; code: string }>();
for (const { path, tree } of sdkPages()) {
  const source = relative(process.cwd(), path);
  const before = examples.size;
  visit(tree, 'code', (block) => {
    if (block.lang !== 'ts' && block.lang !== 'typescript') return;
    const title = block.meta?.match(/^title="src\/([\w-]+)\.ts"$/)?.[1];
    assert(title, `Expected a TypeScript filename in ${source}`);
    const file = resolve(coreRoot, `${title}.mts`);
    assert(!examples.has(file), `Duplicate example ${title} in ${source}`);
    assert(block.position);
    const code = '\n'.repeat(block.position.start.line) + block.value;
    examples.set(file, { source, code });
  });
  assert(examples.size > before, `Missing TypeScript example in ${source}`);
}
const compilerOptions: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.NodeNext,
  types: ['node'],
  typeRoots: [resolve(import.meta.dirname, '../node_modules/@types')],
  strict: true,
  verbatimModuleSyntax: true,
  noUncheckedIndexedAccess: true,
  noEmit: true,
  skipLibCheck: true,
};
const host = ts.createCompilerHost(compilerOptions);
const readFile = host.readFile.bind(host);
host.readFile = (path) => examples.get(path)?.code ?? readFile(path);
const program = ts.createProgram([...examples.keys()], compilerOptions, host);
const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length) {
  let message = ts.formatDiagnostics(diagnostics, host);
  for (const [file, { source }] of examples) {
    message = message.replaceAll(relative(process.cwd(), file), source);
  }
  process.stderr.write(message);
  process.exit(1);
}
