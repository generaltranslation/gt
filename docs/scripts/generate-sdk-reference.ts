import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, relative, resolve } from 'node:path';
import { fromMarkdown } from 'mdast-util-from-markdown';
import ts from 'typescript';
import { visit } from 'unist-util-visit';
import core from '../../packages/core/package.json' with { type: 'json' };
import { type Field, renderReference, tableMarker } from './sdk-reference.ts';

const root = resolve(import.meta.dirname, '../../packages/core');
const docs = resolve(import.meta.dirname, '..');
const reference = resolve(docs, 'en-US/platform/core/v12/reference');
assert(
  core.version.startsWith('12.'),
  'Do not regenerate v12 docs from a different SDK major'
);
const api = resolve(root, core.exports['./api'].import.types);
const runtime = resolve(root, core.exports['./runtime'].import.types);
const translation = 'gt-class-methods/translation';
const pages = [
  'api-client',
  `${translation}/translate`,
  `${translation}/translate-many`,
].map((name) => {
  const source = `docs/sdk/v12/${basename(name)}.mdx.in`;
  const template = readFileSync(resolve(docs, '..', source), 'utf8');
  return { source, template, path: resolve(reference, `${name}.mdx`) };
});

// Virtual ESM files inside Core resolve package self-imports through its public exports.
const examples = new Map<string, { source: string; code: string }>();
for (const { source, template } of pages) {
  const before = examples.size;
  visit(fromMarkdown(template), 'code', (block) => {
    if (block.lang !== 'ts' && block.lang !== 'typescript') return;
    const title = block.meta?.match(/^title="src\/([\w-]+)\.ts"$/)?.[1];
    assert(title, `Expected a TypeScript filename in ${source}`);
    const file = resolve(root, `${title}.mts`);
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
  typeRoots: [resolve(docs, 'node_modules/@types')],
  strict: true,
  verbatimModuleSyntax: true,
  noUncheckedIndexedAccess: true,
  noEmit: true,
  skipLibCheck: true,
};
const host = ts.createCompilerHost(compilerOptions);
const readFile = host.readFile.bind(host);
host.readFile = (path) => examples.get(path)?.code ?? readFile(path);
const program = ts.createProgram(
  [api, runtime, ...examples.keys()],
  compilerOptions,
  host
);
const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length) {
  let message = ts.formatDiagnostics(diagnostics, host);
  for (const [file, { source }] of examples) {
    message = message.replaceAll(relative(process.cwd(), file), source);
  }
  process.stderr.write(message);
  process.exit(1);
}
const checker = program.getTypeChecker();

function exported(path: string, name: string) {
  const file = program.getSourceFile(path);
  const module = file && checker.getSymbolAtLocation(file);
  const symbol =
    module && checker.getExportsOfModule(module).find((s) => s.name === name);
  assert(
    symbol,
    `Cannot resolve ${name} in ${path}. Run pnpm generate:sdk-docs.`
  );
  return symbol;
}

function clientOptions(declarations: ts.SignatureDeclaration[]) {
  const client = declarations[0];
  const config = client?.parameters[0];
  assert(
    declarations.length === 1 &&
      client?.parameters.length === 1 &&
      config?.type &&
      !config.questionToken,
    'Review the createApiClient config parameter before publishing'
  );
  const options = new Map<string, Field>();
  for (const property of checker
    .getTypeFromTypeNode(config.type)
    .getProperties()) {
    if (property.name === 'userTokenProvider') continue;
    const declaration = property.declarations?.[0];
    assert(
      declaration && ts.isPropertySignature(declaration) && declaration.type,
      `Missing client option type: ${property.name}`
    );
    const type = checker.getTypeFromTypeNode(declaration.type);
    const alias = type.aliasSymbol?.declarations?.[0];
    options.set(property.name, {
      type:
        alias &&
        ts.isTypeAliasDeclaration(alias) &&
        type.isUnion() &&
        type.types.every((t) => t.isStringLiteral())
          ? alias.type.getText()
          : declaration.type.getText(),
      optional: !!(property.flags & ts.SymbolFlags.Optional),
    });
  }
  return options;
}

const changes = new Map<string, string>();
for (const { source, template, path } of pages) {
  const marker = template.match(tableMarker);
  assert(marker?.[3], `Missing SDK table in ${source}`);
  const [, kind, entry, name] = marker;
  let symbol: ts.Symbol | undefined;
  if (
    kind === 'Options' &&
    entry === 'generaltranslation/api' &&
    name === 'createApiClient'
  ) {
    symbol = exported(api, name);
  } else if (
    kind === 'Parameters' &&
    entry === 'generaltranslation/runtime' &&
    name?.startsWith('GTRuntime.')
  ) {
    const instance = checker.getDeclaredTypeOfSymbol(
      exported(runtime, 'GTRuntime')
    );
    symbol = instance.getProperty(name.slice('GTRuntime.'.length));
  }
  assert(symbol, `Unknown SDK reference in ${source}: ${marker[0]}`);
  const declarations = checker
    .getTypeOfSymbol(symbol)
    .getCallSignatures()
    .map((s) => s.getDeclaration());
  const fields = kind === 'Options' ? clientOptions(declarations) : undefined;
  const updated = renderReference(template, declarations, fields).replace(
    /^---\n/,
    `---\n# Generated from ${source} by pnpm generate:sdk-docs.\n`
  );
  if (!existsSync(path) || readFileSync(path, 'utf8') !== updated)
    changes.set(path, updated);
}

if (process.argv.includes('--check')) {
  if (changes.size) {
    process.stderr.write(
      `Stale SDK reference. Run pnpm generate:sdk-docs:\n${[...changes.keys()].join('\n')}\n`
    );
    process.exitCode = 1;
  }
} else {
  for (const [path, content] of changes) writeFileSync(path, content);
}
