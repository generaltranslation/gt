import ts from 'typescript';
import type { SdkReference } from './sdk-frontmatter.ts';

type Fields = Map<string, { type: string; optional: boolean }>;

// Resolve only the facts the page uses: a return-only page need not have mergeable parameters.
export type SdkFacts =
  | { kind: 'object'; properties(): Fields }
  | {
      kind: 'function';
      parameters(): Fields;
      options(): Fields;
      returns(): string[];
    };

type Problem = (keys: readonly unknown[], message: string) => Error;

function isPublic(symbol: ts.Symbol, checker: ts.TypeChecker) {
  return (
    !/userTokenProvider/i.test(symbol.name) &&
    !symbol.getJsDocTags(checker).some((tag) => tag.name === 'internal') &&
    !symbol.declarations?.some(
      (d) =>
        ts.getCombinedModifierFlags(d) &
        (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)
    )
  );
}

function parameters(
  first: ts.SignatureDeclaration,
  calls: ts.SignatureDeclaration[]
): Fields {
  const fields: Fields = new Map();
  if (
    calls.some((call) => call.parameters.length !== first.parameters.length)
  ) {
    throw new Error('Overloads have different parameter counts.');
  }
  for (const [index, param] of first.parameters.entries()) {
    const name = param.name.getText();
    const types = calls.map((call) => {
      const p = call.parameters[index];
      if (
        !p?.type ||
        p.name.getText() !== name ||
        !!p.questionToken !== !!param.questionToken
      ) {
        throw new Error(`Incompatible overload for ${name}.`);
      }
      return p.type.getText();
    });
    fields.set(name, {
      type: [...new Set(types)].join(' | '),
      optional: !!param.questionToken,
    });
  }
  return fields;
}

function properties(checker: ts.TypeChecker, object: ts.Type): Fields {
  if (!(object.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection))) {
    throw new Error('Expected an object type.');
  }
  const fields: Fields = new Map();
  for (const property of object.getProperties()) {
    if (!isPublic(property, checker)) continue;
    const declaration = property.declarations?.[0];
    if (
      !declaration ||
      !ts.isPropertySignature(declaration) ||
      !declaration.type
    ) {
      throw new Error(`Missing property type for ${property.name}.`);
    }
    const value = checker.getTypeFromTypeNode(declaration.type);
    const alias = value.aliasSymbol?.declarations?.[0];
    fields.set(property.name, {
      type:
        alias &&
        ts.isTypeAliasDeclaration(alias) &&
        value.isUnion() &&
        value.types.every((t) => t.isStringLiteral())
          ? alias.type.getText()
          : declaration.type.getText(),
      optional: !!(property.flags & ts.SymbolFlags.Optional),
    });
  }
  return fields;
}

export function createSdkExtractor(entries: ReadonlyMap<string, string>) {
  const program = ts.createProgram([...entries.values()], {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    strict: true,
    noEmit: true,
  });
  const checker = program.getTypeChecker();

  return ({ from, symbol }: SdkReference, problem: Problem): SdkFacts => {
    const path = entries.get(from);
    if (!path)
      throw problem(
        ['from'],
        `Expected a public entry: ${[...entries.keys()].join(', ')}.`
      );
    const file = program.getSourceFile(path);
    const module = file && checker.getSymbolAtLocation(file);
    if (!module)
      throw problem(
        ['from'],
        `Missing declarations for ${from}. Build the SDK first.`
      );
    const [name, member, extra] = symbol.split('.');
    let item = checker.getExportsOfModule(module).find((s) => s.name === name);
    if (item && item.flags & ts.SymbolFlags.Alias)
      item = checker.getAliasedSymbol(item);
    if (item && member !== undefined && isPublic(item, checker)) {
      item = checker.getDeclaredTypeOfSymbol(item).getProperty(member);
    }
    if (!item || extra !== undefined || !isPublic(item, checker)) {
      throw problem(
        ['symbol'],
        `${symbol} is not a public export or instance member of ${from}.`
      );
    }
    const type =
      item.flags & ts.SymbolFlags.Type
        ? checker.getDeclaredTypeOfSymbol(item)
        : checker.getTypeOfSymbol(item);
    const calls = type
      .getCallSignatures()
      .map((signature) => signature.getDeclaration());
    const first = calls[0];
    if (!first)
      return { kind: 'object', properties: () => properties(checker, type) };
    if (
      calls.some(
        (call) =>
          call.typeParameters || call.parameters.some((p) => p.dotDotDotToken)
      )
    ) {
      throw problem(
        ['symbol'],
        `${symbol}: Generic and variadic signatures require manual review.`
      );
    }
    return {
      kind: 'function',
      parameters: () => parameters(first, calls),
      options() {
        const config = first.parameters[0];
        if (
          calls.length !== 1 ||
          first.parameters.length !== 1 ||
          !config?.type
        ) {
          throw new Error(
            'An Option table requires a function with one configuration object.'
          );
        }
        return properties(checker, checker.getTypeFromTypeNode(config.type));
      },
      returns() {
        const types = calls.map((call) => {
          if (!call.type) throw new Error('Missing declared return type.');
          return call.type.getText();
        });
        return [...new Set(types)];
      },
    };
  };
}
