import type { NodePath, Scope } from '@babel/traverse';
import * as t from '@babel/types';
import { importedValue } from './imports.js';

export function isExportsObject(node: t.Node, scope: Scope) {
  if (t.isIdentifier(node, { name: 'exports' }))
    return !scope.getBinding('exports');
  return (
    (t.isMemberExpression(node) || t.isOptionalMemberExpression(node)) &&
    t.isIdentifier(node.object, { name: 'module' }) &&
    !scope.getBinding('module') &&
    (node.computed
      ? t.isStringLiteral(node.property, { value: 'exports' })
      : t.isIdentifier(node.property, { name: 'exports' }))
  );
}

/** TypeScript emits live re-exports as getters and exported constants as assignments. */
export function commonJSExport(ref: NodePath) {
  const parent = ref.parentPath;
  if (
    parent?.isAssignmentExpression({ operator: '=' }) &&
    parent.node.right === ref.node
  ) {
    const { left } = parent.node;
    if (
      t.isMemberExpression(left) &&
      isExportsObject(left.object, parent.scope) &&
      (parent.parentPath.isExpressionStatement() ||
        (parent.parentPath.isSequenceExpression() &&
          parent.parentPath.parentPath.isExpressionStatement()))
    ) {
      if (!left.computed && t.isIdentifier(left.property))
        return left.property.name;
      if (t.isStringLiteral(left.property)) return left.property.value;
    }
    return;
  }

  if (!parent?.isReturnStatement() && !parent?.isArrowFunctionExpression())
    return;
  const call = ref.findParent((p) => p.isCallExpression());
  if (
    !call?.isCallExpression() ||
    !call.parentPath.isExpressionStatement() ||
    !t.matchesPattern(call.node.callee, 'Object.defineProperty') ||
    call.scope.getBinding('Object')
  )
    return;
  const [target, key, descriptor] = call.node.arguments;
  if (
    !target ||
    !isExportsObject(target, call.scope) ||
    !t.isStringLiteral(key) ||
    !t.isObjectExpression(descriptor)
  )
    return;
  let getter: t.Node | undefined;
  for (const prop of descriptor.properties) {
    if (t.isSpreadElement(prop) || prop.computed) return;
    if (
      !t.isIdentifier(prop.key, { name: 'get' }) &&
      !t.isStringLiteral(prop.key, { value: 'get' })
    )
      continue;
    if (getter || (t.isObjectMethod(prop) && prop.kind !== 'method')) return;
    getter = t.isObjectMethod(prop) ? prop : prop.value;
  }
  if (
    !t.isFunction(getter) ||
    getter.params.length ||
    getter.async ||
    getter.generator
  )
    return;
  const body = getter.body;
  if (body === ref.node) return key.value;
  if (
    t.isBlockStatement(body) &&
    body.body.length === 1 &&
    t.isReturnStatement(body.body[0]) &&
    body.body[0].argument === ref.node
  )
    return key.value;
}

export function commonJSStar(path: NodePath<t.CallExpression>) {
  const [source, target] = path.node.arguments;
  if (!source || !target || !isExportsObject(target, path.scope)) return;
  const callee = path.get('callee');
  const helper = importedValue(callee);
  if (
    !callee.isIdentifier({ name: '__exportStar' }) &&
    !(helper?.source === 'tslib' && helper.name === '__exportStar')
  )
    return;
  const value = importedValue(path.get('arguments')[0]!); // The source is the first argument.
  if (value?.name === '*') return value;
}
