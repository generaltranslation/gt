import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import core from '../../packages/core/package.json' with { type: 'json' };
import { type Field, renderReference } from './sdk-reference.ts';

const root = resolve(import.meta.dirname, '../../packages/core');
const reference = resolve(
  import.meta.dirname,
  '../en-US/platform/core/v12/reference'
);
assert(
  core.version.startsWith('12.'),
  'Do not regenerate v12 docs from a different SDK major'
);
const api = resolve(root, core.exports['./api'].import.types);
const runtime = resolve(root, core.exports['./runtime'].import.types);
const program = ts.createProgram([api, runtime], {
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  noEmit: true,
  skipLibCheck: true,
});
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

const instance = checker.getDeclaredTypeOfSymbol(
  exported(runtime, 'GTRuntime')
);
const createClient = exported(api, 'createApiClient');
const clientCalls = checker.getTypeOfSymbol(createClient).getCallSignatures();
const client = clientCalls[0]?.getDeclaration();
const config = client?.parameters[0];
assert(
  clientCalls.length === 1 &&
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

const translation = 'gt-class-methods/translation';
const pages = [
  ['api-client', createClient, options],
  [`${translation}/translate`, instance.getProperty('translate')],
  [`${translation}/translate-many`, instance.getProperty('translateMany')],
] as const;

const changes = new Map<string, string>();
for (const [name, symbol, fields] of pages) {
  const path = resolve(reference, `${name}.mdx`);
  assert(symbol, `Missing SDK method for ${path}`);
  const type = checker.getTypeOfSymbol(symbol);
  const declarations = type.getCallSignatures().map((s) => s.getDeclaration());
  const current = readFileSync(path, 'utf8');
  const updated = renderReference(current, declarations, fields);
  if (current !== updated) changes.set(path, updated);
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
