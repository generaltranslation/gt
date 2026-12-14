import { NodePath, VisitNode } from '@babel/traverse';
import { TransformState } from '../../state/types';
import type * as t from '@babel/types';
import {
  isTrackedJsxCall,
  getTrackedJsxComponent,
} from '../../transform/getTrackedVariable';
import { isTranslationComponent } from '../../utils/constants/gt/helpers';
import { injectTComponentParameters } from '../../transform/injection/injectTComponentParameters';

/**
 * Process call expression:
 */
export function processCallExpression(
  state: TransformState
): VisitNode<t.Node, t.CallExpression> {
  return (callExprPath) => {
    if (isTrackedJsxCall(callExprPath, state))
      handleReactInvocation(callExprPath, state);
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
  const { canonicalName, type } = getTrackedJsxComponent(callExprPath, state);
  if (!canonicalName) {
    return;
  }

  // Filter out non-GT components
  if (type !== 'generaltranslation' || !isTranslationComponent(canonicalName)) {
    return;
  }

  // Track the component (increment counter, initialize aggregator, set hash)
  injectTComponentParameters(callExprPath.node, state);
}
