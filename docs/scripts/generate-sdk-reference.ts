import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import core from '../../packages/core/package.json' with { type: 'json' };
import { coreRoot, sdkPages } from './sdk-pages.ts';
import { type Field, renderReference } from './sdk-reference.ts';

const api = resolve(coreRoot, core.exports['./api'].import.types);
const runtime = resolve(coreRoot, core.exports['./runtime'].import.types);
const program = ts.createProgram([api, runtime], {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.NodeNext,
  strict: true,
  noEmit: true,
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
for (const page of sdkPages()) {
  const { from, symbol: name, path } = page;
  let symbol: ts.Symbol | undefined;
  if (from === 'generaltranslation/api' && name === 'createApiClient') {
    symbol = exported(api, name);
  } else if (
    from === 'generaltranslation/runtime' &&
    name.startsWith('GTRuntime.')
  ) {
    const instance = checker.getDeclaredTypeOfSymbol(
      exported(runtime, 'GTRuntime')
    );
    symbol = instance.getProperty(name.slice('GTRuntime.'.length));
  }
  assert(symbol, `Unknown SDK reference in ${path}: ${from} ${name}`);
  const declarations = checker
    .getTypeOfSymbol(symbol)
    .getCallSignatures()
    .map((s) => s.getDeclaration());
  const fields =
    from === 'generaltranslation/api' ? clientOptions(declarations) : undefined;
  const updated = renderReference(page, declarations, fields);
  if (page.content !== updated) changes.set(path, updated);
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
