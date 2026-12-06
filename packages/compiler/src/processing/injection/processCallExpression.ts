import { NodePath, VisitNode } from '@babel/traverse';
import { TransformState } from '../../state/types';
import * as t from '@babel/types';
import { getCalleeNameFromExpression } from '../../utils/parsing/getCalleeNameFromExpression';
import {
  getTrackedVariable,
  getTrackedJsxComponent,
} from '../../transform/getTrackedVariable';
import { isTranslationComponent } from '../../utils/constants/gt/helpers';
import { isReactFunction } from '../../utils/constants/react/helpers';
import { getCalleeNameFromJsxExpressionParam } from '../../transform/jsx-children/utils/getCalleeNameFromJsxExpressionParam';
import { injectTComponentParameters } from '../../transform/injection/injectTComponentParameters';

/**
 * Process call expression:
 */
export function processCallExpression(
  state: TransformState
): VisitNode<t.Node, t.CallExpression> {
  return (callExprPath) => {
    // Get the call expression
    const callExpr = callExprPath.node;

    // Get function name from callee
    const { namespaceName, functionName } =
      getCalleeNameFromExpression(callExpr);
    if (!functionName) {
      return;
    }

    // Get the canonical function name
    const { canonicalName, type } = getTrackedVariable(
      state.scopeTracker,
      namespaceName,
      functionName
    );
    if (!canonicalName) {
      return;
    }

    if (type === 'react' && isReactFunction(canonicalName)) {
      // Handle react variables (jsxDEV, etc.)
      handleReactInvocation(callExprPath, state);
    }
  };
}

/* =============================== */
/* Handlers */
/* =============================== */

/**
 * Handle react function invocations
 * jsxDEV, jsx, jsxs, ...
 *
 * We want to check these because they wrap <T> and other components
 */
function handleReactInvocation(
  callExprPath: NodePath<t.CallExpression>,
  state: TransformState
) {
  const callExpr = callExprPath.node;
  // As in the collection pass: an element type without a name is not a GT component
  const firstArg = callExpr.arguments[0];
  if (!t.isExpression(firstArg)) return;
  const { functionName } = getCalleeNameFromJsxExpressionParam(firstArg);
  if (!functionName) return;
  // Get the canonical function name
  const { canonicalName, type } = getTrackedJsxComponent(callExprPath, state);
  if (!canonicalName) {
    return;
  }

  // Filter out non-GT components
  if (type !== 'generaltranslation' || !isTranslationComponent(canonicalName)) {
    return;
  }

  // Track the component (increment counter, initialize aggregator, set hash)
  injectTComponentParameters(callExpr, state);
}
