import { NodePath, VisitNode } from '@babel/traverse';
import * as t from '@babel/types';
import { TransformState } from '../../state/types';
import { isTranslationComponent } from '../../utils/constants/gt/helpers';
import { getCalleeNameFromExpression } from '../../utils/parsing/getCalleeNameFromExpression';
import { getTrackedVariable } from '../../transform/getTrackedVariable';
import { isReactFunction } from '../../utils/constants/react/helpers';
import { validateTranslationComponentArgs } from '../../transform/validation/validateTranslationComponentArgs';
import { registerTranslationComponent } from '../../transform/registration/registerTranslationComponent';
import { getCalleeNameFromJsxExpressionParam } from '../../transform/jsx-children/utils/getCalleeNameFromJsxExpressionParam';
import { hashSource } from '../../utils/calculateHash';

/**
 * Process call expressions
 * - register <T> + other component content (via jsxDev, jsx, jsxs invocations)
 * - generally validate content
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
  // A GT component is always an element type with a name: one chosen as the call runs, as in jsx(isServer ? Shell : Suspense), is none
  const firstArg = callExpr.arguments[0];
  if (!t.isExpression(firstArg)) return;
  const { namespaceName, functionName } =
    getCalleeNameFromJsxExpressionParam(firstArg);
  if (!functionName) return;
  // Get the canonical function name
  const { canonicalName, type } = getTrackedVariable(
    state.scopeTracker,
    namespaceName,
    functionName
  );
  if (!canonicalName) {
    return;
  }

  // Filter out non-GT components
  if (type !== 'generaltranslation' || !isTranslationComponent(canonicalName)) {
    return;
  }

  // Validate the arguments
  let validation: ReturnType<typeof validateTranslationComponentArgs>;
  try {
    validation = validateTranslationComponentArgs(
      callExprPath,
      canonicalName,
      state
    );
  } catch (error) {
    if (!state.settings.disableBuildChecks) throw error;
    state.errorTracker.addErrors([
      error instanceof Error ? error.message : String(error),
    ]);
    state.stringCollector.incrementCounter();
    return;
  }

  const {
    errors,
    _hash,
    id,
    context,
    children,
    maxChars,
    requiresReview,
    hasDeriveContext,
    hasDeriveChildren,
    hasDynamicSpread,
    hasDynamicAttrSpread,
  } = validation;

  if (errors.length > 0) {
    state.errorTracker.addErrors(errors);
    // Keep the counter aligned with the injection pass when callers inject valid siblings despite an unhashable <T>.
    state.stringCollector.incrementCounter();
    return;
  }

  // Calculate hash (skip when context contains derive or children contain a
  // <Derive> element; for a descendant spread that can change children or a
  // variable name, keep any explicit _hash so chunk-translation minification
  // still records it, and otherwise leave hashing to the runtime)
  const hash =
    hasDeriveContext || hasDeriveChildren
      ? ''
      : _hash ||
        (hasDynamicSpread || children === undefined
          ? ''
          : hashSource({
              source: children,
              ...(context && { context }),
              ...(maxChars != null && { maxChars }),
              ...(requiresReview === true && { requiresReview: true }),
              dataFormat: 'JSX',
            }));

  // Debug: record hash → children mapping
  // Note: children may be undefined when autoderive filters all dynamic-content
  // errors (the early return in constructJsxChildren means value is never set).
  // This is intentional — the compiler signals CLI resolution via hash=''.
  if (state.debugManifest) {
    state.debugManifest.set(hash, children ?? null);
  }

  // Track the component (increment counter, initialize aggregator, set hash)
  registerTranslationComponent(state, hash, {
    children,
    id,
    context,
    requiresReview,
    skipRuntimeTranslate: !!(hasDynamicSpread || hasDynamicAttrSpread),
  });
}
