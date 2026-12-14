import assert from 'node:assert/strict';
import { basename, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { visit } from 'unist-util-visit';
import { coreRoot, sdkPages, shouldCheckExample } from './sdk-pages.ts';

// Virtual ESM files inside Core resolve package self-imports through its public exports.
const examples = new Map<string, { source: string; code: string }>();
for (const { path: source, tree, blocks } of sdkPages()) {
  const before = examples.size;
  visit(tree, 'code', (block) => {
    if (!shouldCheckExample(block)) return;
    assert(block.position);
    const file = resolve(
      coreRoot,
      `${examples.size}-${basename(source)}.mts`
    ).replaceAll(sep, '/');
    const code = '\n'.repeat(block.position.start.line) + block.value;
    examples.set(file, { source, code });
  });
  if (!blocks.length)
    assert(
      examples.size > before,
      `Missing checked TypeScript example in ${source}`
    );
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
    message = message.replaceAll(
      relative(process.cwd(), file).replaceAll(sep, '/'),
      source
    );
  }
  process.stderr.write(message);
  process.exit(1);
}
process.stdout.write(`SDK examples: ${examples.size} type-checked.\n`);
