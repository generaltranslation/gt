import ts from 'typescript';

export type Field = {
  type: string;
  optional: boolean;
  description?: string;
  default?: string;
};
type Fields = Map<string, Field>;

// Resolve only the facts the page uses: a return-only page need not have mergeable parameters.
type SdkFacts =
  | { kind: 'object'; properties(): Fields }
  | {
      kind: 'function';
      parameters(): Fields;
      returns(): string[];
    };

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

function documentation(checker: ts.TypeChecker, symbol: ts.Symbol) {
  const description = ts
    .displayPartsToString(symbol.getDocumentationComment(checker))
    .trim()
    .replace(/^-\s+/, '')
    .replace(/\s+/g, ' ');
  const tag = symbol
    .getJsDocTags(checker)
    .find((t) => t.name === 'defaultValue');
  const fallback = ts.displayPartsToString(tag?.text).trim();
  return {
    ...(description && { description }),
    ...(fallback && { default: fallback }),
  };
}

function parameters(
  checker: ts.TypeChecker,
  first: ts.SignatureDeclaration,
  calls: ts.SignatureDeclaration[],
  typeText: (node: ts.TypeNode) => string
): Fields {
  const fields: Fields = new Map();
  if (
    calls.some((call) => call.parameters.length !== first.parameters.length)
  ) {
    throw new Error('Overloads have different parameter counts.');
  }
  for (const [index, param] of first.parameters.entries()) {
    const name = param.name.getText();
    const descriptions = new Set<string>();
    const defaults = new Set<string>();
    const types = calls.map((call) => {
      const p = call.parameters[index];
      if (
        !p?.type ||
        p.name.getText() !== name ||
        !!p.questionToken !== !!param.questionToken
      ) {
        throw new Error(`Incompatible overload for ${name}.`);
      }
      const symbol = checker.getSymbolAtLocation(p.name);
      if (!symbol || !isPublic(symbol, checker))
        throw new Error(`Review non-public parameter ${name}.`);
      const doc = documentation(checker, symbol);
      if (doc.description) descriptions.add(doc.description);
      if (doc.default) defaults.add(doc.default);
      return typeText(p.type);
    });
    fields.set(name, {
      type: [...new Set(types)].join(' | '),
      optional: !!param.questionToken,
      // Conflicting overload descriptions need a single authored summary.
      ...(descriptions.size === 1 && { description: [...descriptions][0] }),
      ...(defaults.size === 1 && { default: [...defaults][0] }),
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
    // Mapped and intersected properties may point at a different declaration than the consumer sees.
    const effective = checker.getTypeOfSymbol(property);
    if (
      property.declarations?.length !== 1 ||
      (effective !== value && checker.getNonNullableType(effective) !== value)
    ) {
      throw new Error(
        `Review the effective property type for ${property.name} before publishing.`
      );
    }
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
      ...documentation(checker, property),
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
  const publicTypes = new Set<ts.Symbol>();
  const constants = new Map<string, ts.Symbol>();
  for (const fileName of entries.values()) {
    const file = program.getSourceFile(fileName);
    const module = file && checker.getSymbolAtLocation(file);
    if (!module) continue;
    for (const exported of checker.getExportsOfModule(module)) {
      const target =
        exported.flags & ts.SymbolFlags.Alias
          ? checker.getAliasedSymbol(exported)
          : exported;
      publicTypes.add(target);
      if (
        target.flags & ts.SymbolFlags.BlockScopedVariable &&
        isPublic(target, checker)
      ) {
        constants.set(exported.name, target);
      }
    }
  }

  function resolveDefaults(fields: Fields) {
    for (const field of fields.values()) {
      if (!field.default) continue;
      const constant = constants.get(field.default);
      if (!constant) continue;
      const type = checker.getTypeOfSymbol(constant);
      if (type.isNumberLiteral() || type.isStringLiteral())
        field.default = JSON.stringify(type.value);
    }
    return fields;
  }

  function typeText(node: ts.TypeNode) {
    function check(child: ts.Node) {
      if (ts.isTypeReferenceNode(child)) {
        let type = checker.getSymbolAtLocation(child.typeName);
        if (type && type.flags & ts.SymbolFlags.Alias)
          type = checker.getAliasedSymbol(type);
        if (
          !type ||
          (!publicTypes.has(type) &&
            !type.declarations?.some((d) =>
              program.isSourceFileDefaultLibrary(d.getSourceFile())
            ))
        ) {
          throw new Error(
            `${child.typeName.getText()} is not a public SDK type.`
          );
        }
      }
      ts.forEachChild(child, check);
    }
    check(node);
    return node.getText();
  }

  return (from: string, symbol: string): SdkFacts => {
    // The full SDK exposes organization-key creation, but the HTTP contract requires user authentication.
    if (
      symbol === 'OrgHandle.createApiKey' ||
      /^createOrgApiKey/i.test(symbol)
    ) {
      throw new Error(`${symbol} is not a public SDK reference.`);
    }
    const path = entries.get(from);
    if (!path)
      throw new Error(
        `Expected a public entry: ${[...entries.keys()].join(', ')}.`
      );
    const file = program.getSourceFile(path);
    const module = file && checker.getSymbolAtLocation(file);
    if (!module)
      throw new Error(`Missing declarations for ${from}. Build the SDK first.`);
    const [name, member, extra] = symbol.split('.');
    let item = checker.getExportsOfModule(module).find((s) => s.name === name);
    if (item && item.flags & ts.SymbolFlags.Alias)
      item = checker.getAliasedSymbol(item);
    if (item && member !== undefined && isPublic(item, checker)) {
      item = checker.getDeclaredTypeOfSymbol(item).getProperty(member);
    }
    if (!item || extra !== undefined || !isPublic(item, checker)) {
      throw new Error(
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
      return {
        kind: 'object',
        properties: () => resolveDefaults(properties(checker, type)),
      };
    if (
      calls.some(
        (call) =>
          call.typeParameters || call.parameters.some((p) => p.dotDotDotToken)
      )
    ) {
      throw new Error(
        `${symbol}: Generic and variadic signatures require manual review.`
      );
    }
    return {
      kind: 'function',
      parameters: () =>
        resolveDefaults(parameters(checker, first, calls, typeText)),
      returns() {
        const types = calls.map((call) => {
          if (!call.type) throw new Error('Missing declared return type.');
          return typeText(call.type);
        });
        return [...new Set(types)];
      },
    };
  };
}
