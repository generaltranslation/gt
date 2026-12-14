import ts from 'typescript';
import type { SdkReference } from './sdk-frontmatter.ts';

type Fields = {
  kind: 'parameter' | 'option' | 'property';
  entries: Map<string, { type?: string; optional?: boolean }>;
};

export type SdkFacts = {
  fields?: Fields;
  returns?: { anchor: string; types: string[] };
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

function parameterFields(
  calls: ts.SignatureDeclaration[],
  infer: SdkReference['infer'],
  invalid: (message: string) => Error
): Fields {
  const first = calls[0];
  if (!first) throw invalid('parameterTypes requires a function or method.');
  const optionality = infer.includes('optionality');
  const fields: Fields = { kind: 'parameter', entries: new Map() };
  for (const [index, param] of first.parameters.entries()) {
    const key = param.name.getText();
    const types = calls.map((call) => {
      const p = call.parameters[index];
      if (
        !p?.type ||
        p.name.getText() !== key ||
        call.parameters.length !== first.parameters.length ||
        (optionality && !!p.questionToken !== !!param.questionToken)
      ) {
        throw invalid(`Incompatible overload for ${key}.`);
      }
      return p.type.getText();
    });
    fields.entries.set(key, {
      type: infer.includes('parameterTypes')
        ? [...new Set(types)].join(' | ')
        : undefined,
      optional: optionality ? !!param.questionToken : undefined,
    });
  }
  return fields;
}

function objectFields(
  checker: ts.TypeChecker,
  object: ts.Type,
  infer: SdkReference['infer'],
  invalid: (message: string) => Error
): Fields {
  if (!(object.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)))
    throw invalid('Expected an object type.');
  const optionality = infer.includes('optionality');
  const fields: Fields = {
    kind: infer.includes('optionTypes') ? 'option' : 'property',
    entries: new Map(),
  };
  for (const property of object.getProperties()) {
    if (!isPublic(property, checker)) continue;
    const declaration = property.declarations?.[0];
    let text: string | undefined;
    if (infer.includes('propertyTypes') || infer.includes('optionTypes')) {
      if (
        !declaration ||
        !ts.isPropertySignature(declaration) ||
        !declaration.type
      )
        throw invalid(`Missing property type for ${property.name}.`);
      const value = checker.getTypeFromTypeNode(declaration.type);
      const alias = value.aliasSymbol?.declarations?.[0];
      text =
        alias &&
        ts.isTypeAliasDeclaration(alias) &&
        value.isUnion() &&
        value.types.every((t) => t.isStringLiteral())
          ? alias.type.getText()
          : declaration.type.getText();
    }
    fields.entries.set(property.name, {
      type: text,
      optional: optionality
        ? !!(property.flags & ts.SymbolFlags.Optional)
        : undefined,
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

  return (sdk: SdkReference, problem: Problem): SdkFacts => {
    const { from, symbol, infer } = sdk;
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
    const invalid = (message: string) =>
      problem(['infer'], `${symbol}: ${message}`);
    const facts: SdkFacts = {};
    if (
      calls.some(
        (call) =>
          call.typeParameters || call.parameters.some((p) => p.dotDotDotToken)
      )
    )
      throw invalid('Generic and variadic signatures require manual review.');
    if (infer.includes('returnType')) {
      if (!calls.length)
        throw invalid('returnType requires a function or method.');
      const types = calls.map((call) => {
        if (!call.type) throw invalid('Missing declared return type.');
        return call.type.getText();
      });
      facts.returns = {
        anchor: sdk.returnAnchor ?? 'returns',
        types: [...new Set(types)],
      };
    }
    if (infer.every((key) => key === 'returnType')) return facts;
    const first = calls[0];
    if (first && !infer.includes('optionTypes')) {
      if (infer.includes('propertyTypes'))
        throw invalid('Use parameterTypes for a function or method.');
      facts.fields = parameterFields(calls, infer, invalid);
      return facts;
    }
    let object = type;
    if (infer.includes('optionTypes')) {
      const config = first?.parameters[0];
      if (
        calls.length !== 1 ||
        first?.parameters.length !== 1 ||
        !config?.type
      ) {
        throw invalid(
          'optionTypes requires a function with one configuration object.'
        );
      }
      object = checker.getTypeFromTypeNode(config.type);
    } else if (infer.includes('parameterTypes')) {
      throw invalid('Use propertyTypes for an object.');
    }
    facts.fields = objectFields(checker, object, infer, invalid);
    return facts;
  };
}
