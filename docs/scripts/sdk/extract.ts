import ts from 'typescript';
import { sdkCompilerOptions } from './packages.ts';

type Field = {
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
      properties(): Fields;
      parameters(): Fields;
      returns(): string[];
    };

function isPublic(symbol: ts.Symbol, checker: ts.TypeChecker) {
  return (
    !/userTokenProvider/i.test(symbol.name) &&
    symbol.name !== '$_hash' &&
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
    if (!ts.isIdentifier(param.name) || param.dotDotDotToken)
      throw new Error(
        'Destructured and rest parameters require manual documentation.'
      );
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
      const text = typeText(p.type);
      const generic = call.typeParameters?.find((t) => t.name.text === text);
      return generic?.constraint
        ? `${text} extends ${typeText(generic.constraint)}`
        : text;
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

function properties(
  checker: ts.TypeChecker,
  object: ts.Type,
  typeText: (node: ts.TypeNode) => string
): Fields {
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
      property.declarations?.length === 1 &&
      value.isTypeParameter() &&
      effective.isTypeParameter()
    ) {
      const param = effective.symbol.declarations?.[0];
      if (param && ts.isTypeParameterDeclaration(param) && param.constraint) {
        fields.set(property.name, {
          type: `${param.name.text} extends ${typeText(param.constraint)}`,
          optional: !!(property.flags & ts.SymbolFlags.Optional),
          ...documentation(checker, property),
        });
        continue;
      }
    }
    const optional = !!(property.flags & ts.SymbolFlags.Optional);
    const declared = value.isUnion() ? value.types : [value];
    const matchesOptional =
      optional &&
      effective.isUnion() &&
      declared.every((t) => effective.types.includes(t)) &&
      effective.types.every(
        (t) => declared.includes(t) || t.flags & ts.TypeFlags.Undefined
      );
    if (
      property.declarations?.length !== 1 ||
      (effective !== value && !matchesOptional)
    ) {
      throw new Error(
        `Review the effective property type for ${property.name} before publishing.`
      );
    }
    fields.set(property.name, {
      type:
        value.aliasSymbol &&
        !(
          ts.isTypeReferenceNode(declaration.type) &&
          ts.isQualifiedName(declaration.type.typeName)
        ) &&
        value.isUnion() &&
        // Keep long inventories such as FileFormat out of individual table cells.
        value.types.length <= 8 &&
        value.types.every((t) => t.isStringLiteral())
          ? value.types
              .map((t) =>
                checker.typeToString(
                  t,
                  undefined,
                  ts.TypeFormatFlags.UseSingleQuotesForStringLiteralType
                )
              )
              // TypeScript orders inferred choices by when other pages first used each literal.
              .sort()
              .join(' | ')
          : typeText(declaration.type),
      optional,
      ...documentation(checker, property),
    });
  }
  return fields;
}

export function createSdkExtractor(
  entries: ReadonlyMap<string, string>,
  defaults: readonly string[] = []
) {
  const publicFiles = new Set(entries.values());
  const files = [...publicFiles, ...defaults];
  const program = ts.createProgram(files, sdkCompilerOptions);
  const checker = program.getTypeChecker();
  const publicTypes = new Map<ts.Symbol, Map<string, string>>();
  const constants = new Map<string, ts.Symbol | null>();
  for (const fileName of files) {
    const file = program.getSourceFile(fileName);
    const module = file && checker.getSymbolAtLocation(file);
    if (!module) continue;
    for (const exported of checker.getExportsOfModule(module)) {
      const target =
        exported.flags & ts.SymbolFlags.Alias
          ? checker.getAliasedSymbol(exported)
          : exported;
      if (!isPublic(target, checker)) continue;
      if (publicFiles.has(fileName)) {
        const aliases = publicTypes.get(target) ?? new Map<string, string>();
        aliases.set(fileName, exported.name);
        publicTypes.set(target, aliases);
      }
      if (target.flags & ts.SymbolFlags.BlockScopedVariable) {
        const previous = constants.get(exported.name);
        constants.set(
          exported.name,
          previous === undefined || previous === target ? target : null
        );
      }
    }
  }

  function resolveDefaults(fields: Fields) {
    for (const field of fields.values()) {
      if (!field.default) continue;
      const constant = constants.get(field.default);
      if (constant === null)
        throw new Error(`Ambiguous SDK default: ${field.default}.`);
      if (!constant) continue;
      const type = checker.getTypeOfSymbol(constant);
      if (type.isNumberLiteral() || type.isStringLiteral())
        field.default = JSON.stringify(type.value);
      else if (type.flags & ts.TypeFlags.BooleanLiteral)
        field.default = checker.typeToString(type);
    }
    return fields;
  }

  function renderType(
    node: ts.TypeNode,
    entry: string,
    seen = new Set<ts.Symbol>()
  ) {
    const replacements: { start: number; end: number; name: string }[] = [];
    function check(child: ts.Node) {
      if (ts.isTypeReferenceNode(child) || ts.isImportTypeNode(child)) {
        const ref = ts.isImportTypeNode(child)
          ? child.qualifier
          : child.typeName;
        if (!ref) throw new Error('Expected a named type.');
        let type = checker.getSymbolAtLocation(ref);
        if (type && type.flags & ts.SymbolFlags.Alias)
          type = checker.getAliasedSymbol(type);
        if (!type || !isPublic(type, checker))
          throw new Error(`Review non-public type ${ref.getText()}.`);
        const names = publicTypes.get(type);
        let name = names?.get(entry) ?? names?.values().next().value;
        if (
          !name &&
          !(type.flags & ts.SymbolFlags.TypeParameter) &&
          !type.declarations?.some(
            (d) =>
              program.isSourceFileDefaultLibrary(d.getSourceFile()) ||
              /\/node_modules\/(?:@types|@rrweb|@vue|svelte|vue|react|next|sanity|payload|vite)\//.test(
                d.getSourceFile().fileName
              )
          )
        ) {
          const alias = type.declarations?.[0];
          if (
            !alias ||
            !ts.isTypeAliasDeclaration(alias) ||
            alias.typeParameters ||
            seen.has(type)
          )
            throw new Error(`${ref.getText()} is not a public SDK type.`);
          const value = alias.type;
          if (
            ![
              ts.SyntaxKind.StringKeyword,
              ts.SyntaxKind.NumberKeyword,
              ts.SyntaxKind.BooleanKeyword,
            ].includes(value.kind) &&
            !ts.isFunctionTypeNode(value) &&
            !ts.isUnionTypeNode(value) &&
            !(
              ts.isTypeReferenceNode(value) &&
              ['Record', 'Pick'].includes(value.typeName.getText())
            )
          )
            throw new Error(`${ref.getText()} is not a public SDK type.`);
          name = renderType(value, entry, new Set(seen).add(type));
          if (
            child !== node &&
            (ts.isUnionTypeNode(value) || ts.isFunctionTypeNode(value))
          )
            name = '(' + name + ')';
        }
        if (name && (ts.isImportTypeNode(child) || ref.getText() !== name)) {
          replacements.push({
            start: child.getStart() - node.getStart(),
            end: ref.end - node.getStart(),
            name,
          });
        }
      }
      ts.forEachChild(child, check);
    }
    check(node);
    let text = node.getText();
    for (const { start, end, name } of replacements.reverse())
      text = text.slice(0, start) + name + text.slice(end);
    return text.replace(/\s*[\r\n]\s*/g, ' ');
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
    const typeOnly = item?.declarations?.some(
      ts.isTypeOnlyImportOrExportDeclaration
    );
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
      item.flags & ts.SymbolFlags.Value
        ? checker.getTypeOfSymbol(item)
        : checker.getDeclaredTypeOfSymbol(item);
    const typeText = (node: ts.TypeNode) => renderType(node, path);
    const fields = (object: ts.Type) =>
      resolveDefaults(properties(checker, object, typeText));
    // Vue and Svelte put the user props in a type argument, not the component's call signature.
    const declaration = item.valueDeclaration;
    const wrapper =
      declaration && ts.isVariableDeclaration(declaration) && declaration.type;
    if (
      wrapper &&
      ((ts.isTypeReferenceNode(wrapper) &&
        wrapper.typeName.getText() === 'GTComponent') ||
        (ts.isImportTypeNode(wrapper) &&
          wrapper.qualifier?.getText() === 'Component' &&
          ts.isLiteralTypeNode(wrapper.argument) &&
          ts.isStringLiteral(wrapper.argument.literal) &&
          wrapper.argument.literal.text === 'svelte'))
    ) {
      const props = wrapper.typeArguments?.[0];
      if (props)
        return {
          kind: 'object',
          properties: () => fields(checker.getTypeFromTypeNode(props)),
        };
    }
    const callable = type.getCallSignatures();
    const signatures = callable.length
      ? callable
      : type.getConstructSignatures();
    const calls = signatures.map((signature) => signature.getDeclaration());
    if (
      calls.some(
        (call) =>
          !call ||
          ts.getCombinedModifierFlags(call) &
            (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)
      )
    ) {
      throw new Error(`${symbol} needs a public declaration.`);
    }
    const first = calls[0];
    if (!first)
      return {
        kind: 'object',
        properties: () => fields(type),
      };
    if (typeOnly && !member && item.flags & ts.SymbolFlags.Value)
      throw new Error(`${symbol} is a type-only export of ${from}.`);
    return {
      kind: 'function',
      properties() {
        const props = first.parameters[0];
        if (
          !/^[A-Z]/.test(symbol) ||
          calls.length !== 1 ||
          !props?.type ||
          (!ts.isObjectBindingPattern(props.name) &&
            props.name.getText() !== 'props')
        ) {
          throw new Error(
            `${symbol} is not an object type or a component with declared props.`
          );
        }
        return fields(checker.getTypeFromTypeNode(props.type));
      },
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
