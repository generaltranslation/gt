import assert from 'node:assert/strict';
import { basename, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { visit } from 'unist-util-visit';
import { sdkPages, shouldCheckExample } from './pages.ts';
import { sdkCompilerOptions, sdkEntries } from './packages.ts';

const entries = sdkEntries();
const examples = new Map<string, { source: string; code: string }>();
for (const { path: source, tree, blocks } of sdkPages()) {
  const before = examples.size;
  visit(tree, 'code', (block) => {
    if (!shouldCheckExample(block)) return;
    assert(block.position);
    // Resolve peer imports in the SDK package that owns this example.
    const owner = ts
      .preProcessFile(block.value)
      .importedFiles.map((ref) => entries.get(ref.fileName))
      .find(Boolean);
    const file = resolve(
      owner ? resolve(owner, '..') : import.meta.dirname,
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
  ...sdkCompilerOptions,
  paths: Object.fromEntries([...entries].map(([name, path]) => [name, [path]])),
  types: ['node'],
  typeRoots: [resolve(import.meta.dirname, '../../node_modules/@types')],
  verbatimModuleSyntax: true,
  noUncheckedIndexedAccess: true,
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
