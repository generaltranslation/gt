import { Scope, NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import { isGTImportSource, isPluralComponent } from '../gt/helpers';
import { GT_COMPONENT_TYPES } from '../gt/constants';

const USER_VARIABLE_COMPONENT_NAMES: ReadonlySet<string> = new Set([
  GT_COMPONENT_TYPES.Var,
  GT_COMPONENT_TYPES.Num,
  GT_COMPONENT_TYPES.Currency,
  GT_COMPONENT_TYPES.DateTime,
  GT_COMPONENT_TYPES.RelativeTime,
  GT_COMPONENT_TYPES.N,
]);

/**
 * Given a NodePath to the first argument of a jsx() call (the component identifier),
 * resolve it to its original imported name from a GT source.
 * Returns null if the identifier is not imported from a GT library.
 */
export function resolveFirstArgGTName(
  firstArgPath: NodePath<t.Expression>
): string | null {
  if (firstArgPath.isMemberExpression()) {
    return resolveGTMemberName(firstArgPath.node, firstArgPath.scope);
  }
  if (!firstArgPath.isIdentifier()) return null;

  const binding = firstArgPath.scope.getBinding(firstArgPath.node.name);
  if (
    !binding ||
    binding.constantViolations.some(
      (violation) =>
        violation.getFunctionParent() !== firstArgPath.getFunctionParent() ||
        binding.path.getFunctionParent() !== firstArgPath.getFunctionParent() ||
        Boolean(
          firstArgPath.findParent(
            (parent) =>
              parent.isLoop() &&
              Boolean(
                violation.findParent((ancestor) => ancestor === parent)
              ) &&
              !(
                (binding.kind === 'let' || binding.kind === 'const') &&
                binding.path.findParent(
                  (ancestor) => ancestor === parent.get('body')
                )
              )
          )
        ) ||
        violation.node.start == null ||
        firstArgPath.node.start == null ||
        violation.node.start <= firstArgPath.node.start
    )
  )
    return null;
  if (binding.path.isVariableDeclarator())
    return (
      resolveCommonJSExport(
        binding.path.node,
        firstArgPath.node.name,
        binding.path.scope
      ) ?? null
    );
  if (!binding.path.isImportSpecifier()) return null;
  const imported = binding.path.node.imported;
  const originalName = t.isIdentifier(imported)
    ? imported.name
    : imported.value;
  const parentPath = binding.path.parentPath;
  return parentPath?.isImportDeclaration() &&
    isGTImportSource(parentPath.node.source.value)
    ? originalName
    : null;
}

/** Check if first arg of jsx call is user-written T (not GtInternalTranslateJsx) */
export function isUserTranslationComponent(
  firstArgPath: NodePath<t.Expression>
): boolean {
  return resolveFirstArgGTName(firstArgPath) === GT_COMPONENT_TYPES.T;
}

/** Check if first arg is user-written Var, Num, Currency, DateTime, RelativeTime, or N */
export function isUserVariableComponent(
  firstArgPath: NodePath<t.Expression>
): boolean {
  const name = resolveFirstArgGTName(firstArgPath);
  return name !== null && USER_VARIABLE_COMPONENT_NAMES.has(name);
}

/** Check if first arg is Select, Plural or Ordinal */
export function isGTBranchComponent(
  firstArgPath: NodePath<t.Expression>
): boolean {
  const name = resolveFirstArgGTName(firstArgPath);
  return name === GT_COMPONENT_TYPES.Select || isPluralComponent(name);
}

/** Check if first arg is Derive */
export function isGTDeriveComponent(
  firstArgPath: NodePath<t.Expression>
): boolean {
  const name = resolveFirstArgGTName(firstArgPath);
  return name === GT_COMPONENT_TYPES.Derive;
}

export function resolveGTMemberName(
  member: t.MemberExpression,
  scope: Scope
): string | null {
  const { object, property, computed } = member;
  if (computed || !t.isIdentifier(object) || !t.isIdentifier(property))
    return null;
  const binding = scope.getBinding(object.name);
  if (!binding?.constant) return null;
  if (binding.path.isVariableDeclarator()) {
    return isRequiredGTNamespace(binding.path) ? property.name : null;
  }
  if (
    !binding.path.isImportNamespaceSpecifier() &&
    !binding.path.isImportDefaultSpecifier()
  )
    return null;
  const declaration = binding.path.parentPath;
  return declaration.isImportDeclaration() &&
    declaration.node.importKind !== 'type' &&
    isGTImportSource(declaration.node.source.value)
    ? property.name
    : null;
}

function requiredSource(
  node: t.Node | null | undefined,
  scope: Scope
): string | undefined {
  if (
    !t.isCallExpression(node) ||
    !t.isIdentifier(node.callee, { name: 'require' }) ||
    node.arguments.length !== 1 ||
    scope.getBinding('require')
  )
    return undefined;
  const [source] = node.arguments;
  return t.isStringLiteral(source) ? source.value : undefined;
}

function isImportStar(
  callee: t.CallExpression['callee'],
  scope: Scope
): boolean {
  const helper = '__importStar';
  if (
    t.isMemberExpression(callee) &&
    !callee.computed &&
    t.isIdentifier(callee.object) &&
    t.isIdentifier(callee.property, { name: helper })
  ) {
    const binding = scope.getBinding(callee.object.name);
    return (
      !!binding?.constant &&
      binding.path.isVariableDeclarator() &&
      t.isIdentifier(binding.path.node.id) &&
      requiredSource(binding.path.node.init, binding.path.scope) === 'tslib'
    );
  }
  if (!t.isIdentifier(callee, { name: helper })) return false;
  const binding = scope.getBinding(helper);
  if (!binding?.constant || !binding.path.isVariableDeclarator()) return false;
  // TypeScript guards its inline helper with (this && this.__importStar) || ... .
  const { init } = binding.path.node;
  return (
    t.isLogicalExpression(init, { operator: '||' }) &&
    t.isLogicalExpression(init.left, { operator: '&&' }) &&
    t.isThisExpression(init.left.left) &&
    t.isMemberExpression(init.left.right, { computed: false }) &&
    t.isThisExpression(init.left.right.object) &&
    t.isIdentifier(init.left.right.property, { name: helper })
  );
}

export function isRequiredGTNamespace(
  path: NodePath<t.VariableDeclarator>
): boolean {
  const { id, init } = path.node;
  if (
    !t.isIdentifier(id) ||
    !t.isCallExpression(init) ||
    init.arguments.length !== 1
  )
    return false;
  const source =
    requiredSource(init, path.scope) ??
    (isImportStar(init.callee, path.scope)
      ? requiredSource(init.arguments[0], path.scope)
      : undefined);
  return source !== undefined && isGTImportSource(source);
}

export function resolveCommonJSExport(
  declaration: t.VariableDeclarator,
  name: string,
  scope: Scope
): string | undefined {
  const { id, init } = declaration;
  const call =
    t.isMemberExpression(init) && !init.computed ? init.object : init;
  const source = requiredSource(call, scope);
  if (source === undefined || !isGTImportSource(source)) return undefined;
  if (
    t.isIdentifier(id) &&
    t.isMemberExpression(init) &&
    t.isIdentifier(init.property)
  )
    return init.property.name;
  if (!t.isObjectPattern(id) || call !== init) return undefined;
  for (const property of id.properties) {
    if (
      t.isObjectProperty(property) &&
      !property.computed &&
      t.isIdentifier(property.key) &&
      t.isIdentifier(property.value, { name })
    )
      return property.key.name;
  }
  return undefined;
}
