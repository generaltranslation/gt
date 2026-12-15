import type { Binding, NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import { getImportedName } from '../../react/jsx/utils/stringParsing/extractMessageTrees/imports.js';

export function staticKey(key: t.Node, computed: boolean) {
  if (!computed && t.isIdentifier(key)) return key.name;
  if (t.isStringLiteral(key)) return key.value;
}

export function literalSpecifier(node: t.Node | undefined) {
  if (t.isStringLiteral(node)) return node.value;
  if (t.isTemplateLiteral(node) && !node.expressions.length)
    return node.quasis[0]?.value.cooked ?? '';
  return '';
}

export function isNamespaceWrapper(callee: t.Node): boolean {
  if (t.isSequenceExpression(callee))
    return isNamespaceWrapper(callee.expressions.at(-1)!); // The last expression supplies the callee.
  if (t.isMemberExpression(callee)) {
    if (t.isIdentifier(callee.property, { name: '_' }))
      return isNamespaceWrapper(callee.object);
    return isNamespaceWrapper(callee.property);
  }
  return (
    t.isIdentifier(callee) &&
    [
      '__importStar',
      '__importDefault',
      '_interopRequireDefault',
      '_interop_require_default',
      '__toESM',
      '_interopRequireWildcard',
      '_interop_require_wildcard',
    ].includes(callee.name)
  );
}

export function stableValue(path: NodePath, seen = new Set<Binding>()) {
  while (true) {
    if (
      path.isTSAsExpression() ||
      path.isTSSatisfiesExpression() ||
      path.isTSTypeAssertion() ||
      path.isTSNonNullExpression() ||
      path.isParenthesizedExpression()
    ) {
      path = path.get('expression') as NodePath;
      continue;
    }
    if (!path.isIdentifier()) return path;
    const binding = path.scope.getBinding(path.node.name);
    if (
      !binding?.constant ||
      !binding.path.isVariableDeclarator() ||
      !t.isIdentifier(binding.path.node.id) ||
      seen.has(binding)
    )
      return path;
    const init = binding.path.get('init');
    if (!init.isExpression()) return path;
    seen.add(binding);
    path = init;
  }
}

export type ImportedValue = {
  source: string;
  name: string;
  kind: 'imports' | 'requires';
  member?: string;
};

export function exportName(ref: ImportedValue) {
  return ref.name === '*' && ref.kind === 'requires' ? 'default' : ref.name;
}

export function selectMember(from: ImportedValue, member: string) {
  return from.name === '*' ? { ...from, name: member } : { ...from, member };
}

export function destructuredMember(binding: Binding) {
  const declaration = binding.path;
  if (!binding.constant || !declaration.isVariableDeclarator()) return;
  const { id } = declaration.node;
  const object = declaration.get('init');
  if (!object.isExpression() || !t.isObjectPattern(id)) return;
  for (const property of id.properties) {
    if (!t.isObjectProperty(property)) continue;
    const local = t.isAssignmentPattern(property.value)
      ? property.value.left
      : property.value;
    if (local === binding.identifier) {
      const name = staticKey(property.key, property.computed);
      if (name !== undefined) return { object, name };
    }
  }
}

/** Keep the selected property when following destructuring, which Babel's path.resolve() discards. */
export function importedValue(path: NodePath, keepMember = false) {
  const seen = new Set<Binding>();

  function select(object: NodePath, name: string | undefined) {
    const from = read(object);
    if (!from || name === undefined || from.member !== undefined) return;
    if (keepMember) return selectMember(from, name);
    if (from.name === '*' || from.name === 'default') return { ...from, name };
  }

  function read(path: NodePath): ImportedValue | undefined {
    const value = stableValue(path, seen);
    if (value.isSequenceExpression())
      return read(value.get('expressions').at(-1)!); // The last expression supplies the value.
    if (value.isAwaitExpression()) return read(value.get('argument'));
    if (value.isMemberExpression())
      return select(
        value.get('object'),
        staticKey(value.node.property, value.node.computed)
      );
    if (value.isOptionalMemberExpression())
      return select(
        value.get('object'),
        staticKey(value.node.property, value.node.computed)
      );
    if (value.isImportExpression())
      return {
        source: literalSpecifier(value.node.source),
        name: '*',
        kind: 'imports',
      };
    if (value.isCallExpression()) {
      const { callee, arguments: args } = value.node;
      if (
        t.isImport(callee) ||
        (t.isIdentifier(callee, { name: 'require' }) &&
          !value.scope.getBinding('require'))
      )
        return {
          source: literalSpecifier(args[0]),
          name: '*',
          kind: t.isImport(callee) ? 'imports' : 'requires',
        };
      const first = value.get('arguments')[0];
      if (first && isNamespaceWrapper(callee)) return read(first);
      return;
    }

    if (!value.isIdentifier()) return;
    const binding = value.scope.getBinding(value.node.name);
    if (!binding || binding.constantViolations.length || seen.has(binding))
      return;
    seen.add(binding);
    const declaration = binding.path;
    if (declaration.parentPath?.isImportDeclaration()) {
      const source = declaration.parentPath.node.source.value;
      if (declaration.isImportSpecifier())
        return {
          source,
          kind: 'imports',
          name: getImportedName(declaration.node),
        };
      if (declaration.isImportDefaultSpecifier())
        return { source, kind: 'imports', name: 'default' };
      if (declaration.isImportNamespaceSpecifier())
        return { source, kind: 'imports', name: '*' };
    }

    const member = destructuredMember(binding);
    if (member) return select(member.object, member.name);
  }
  return read(path);
}
