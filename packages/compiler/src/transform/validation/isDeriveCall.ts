import type { Scope } from '@babel/traverse';
import * as t from '@babel/types';
import type { TransformState } from '../../state/types';
import { GT_OTHER_FUNCTIONS } from '../../utils/constants/gt/constants';
import { resolveGTMemberName } from '../../utils/constants/resolveIdentifier/isGTComponent';
import { getMemberCallee } from '../getTrackedVariable';

/**
 * Whether an expression is one derive() call with one argument. <T> reads
 * derive() only as its whole context, so text joined to it is not accepted.
 */
export function isDeriveCall(
  expr: t.Expression,
  state: TransformState,
  scope: Scope
): boolean {
  if (
    !t.isCallExpression(expr) ||
    expr.arguments.length !== 1 ||
    !t.isExpression(expr.arguments[0])
  )
    return false;

  const { callee } = expr;
  if (t.isIdentifier(callee)) {
    return (
      state.scopeTracker.getTranslationVariable(callee.name)?.canonicalName ===
      GT_OTHER_FUNCTIONS.derive
    );
  }
  const member = getMemberCallee(callee);
  return (
    !!member && resolveGTMemberName(member, scope) === GT_OTHER_FUNCTIONS.derive
  );
}
