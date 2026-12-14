import * as t from '@babel/types';
import type { NodePath } from '@babel/traverse';
import { DERIVE_FUNCTION } from '../../constants.js';
import {
  isGtNamespace,
  resolveGtExportFromBinding,
} from '../../jsxParsing/resolveJsxTag.js';

export function isDeriveCall({
  expr,
  tPath,
}: {
  expr: t.Expression;
  tPath: NodePath;
}): boolean {
  if (!t.isCallExpression(expr)) return false;
  const { callee } = expr;
  if (t.isIdentifier(callee)) {
    const binding = tPath.scope.getBinding(callee.name);
    return (
      binding?.constantViolations.length === 0 &&
      resolveGtExportFromBinding(binding, callee.name) === DERIVE_FUNCTION
    );
  }
  return (
    t.isMemberExpression(callee) &&
    !callee.computed &&
    t.isIdentifier(callee.property, { name: DERIVE_FUNCTION }) &&
    t.isIdentifier(callee.object) &&
    isGtNamespace(tPath.scope.getBinding(callee.object.name))
  );
}
