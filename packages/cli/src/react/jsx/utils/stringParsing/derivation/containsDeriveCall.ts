import * as t from '@babel/types';
import type { NodePath } from '@babel/traverse';
import { DERIVE_FUNCTION } from '../../constants.js';
import { isDeriveCall } from './isDeriveCall.js';

export function containsDeriveCall(
  expr: t.Expression,
  tPath: NodePath
): boolean {
  if (t.isCallExpression(expr)) {
    // Keep the unresolved-derive diagnostic for a shadowed helper.
    return (
      t.isIdentifier(expr.callee, { name: DERIVE_FUNCTION }) ||
      isDeriveCall({ expr, tPath })
    );
  }
  if (t.isBinaryExpression(expr)) {
    return (
      (t.isExpression(expr.left) && containsDeriveCall(expr.left, tPath)) ||
      (t.isExpression(expr.right) && containsDeriveCall(expr.right, tPath))
    );
  }
  if (t.isTemplateLiteral(expr)) {
    return expr.expressions.some(
      (e) => t.isExpression(e) && containsDeriveCall(e, tPath)
    );
  }
  if (t.isConditionalExpression(expr)) {
    return (
      containsDeriveCall(expr.consequent, tPath) ||
      containsDeriveCall(expr.alternate, tPath)
    );
  }
  if (t.isParenthesizedExpression(expr)) {
    return containsDeriveCall(expr.expression, tPath);
  }
  return false;
}
