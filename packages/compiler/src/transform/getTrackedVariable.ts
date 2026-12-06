import type { NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import type { TransformState } from '../state/types';
import { resolveFirstArgGTName } from '../utils/constants/resolveIdentifier/isGTComponent';
import { getCalleeNameFromJsxExpressionParam } from './jsx-children/utils/getCalleeNameFromJsxExpressionParam';
import { ScopeTracker } from '../state/ScopeTracker';
import { VariableType } from '../state/ScopeTracker';

/**
 * Given state, namespace, and functionname, return:
 * - canonicalName
 * - type
 */
export function getTrackedVariable(
  scopeTracker: ScopeTracker,
  namespaceName: string | null,
  functionName: string | null
): {
  canonicalName: string | undefined;
  type: VariableType | undefined;
} {
  if (!functionName) {
    return {
      canonicalName: undefined,
      type: undefined,
    };
  }

  // If namespace, no alias resolution needed
  if (namespaceName) {
    if (!scopeTracker.hasNamespaceImport(namespaceName)) {
      return {
        canonicalName: undefined,
        type: undefined,
      };
    }
    return {
      canonicalName: functionName,
      type: 'generaltranslation', // TODO: revisit this when we add support for multiple namespaces
    };
  }

  // Resolve aliased function name
  const variable = scopeTracker.getVariable(functionName);
  return {
    canonicalName: variable?.canonicalName ?? undefined,
    type: variable?.type ?? undefined,
  };
}

/** Resolves JSX component imports at the use, including assignments earlier in that scope. */
export function getTrackedJsxComponent(
  path: NodePath<t.CallExpression>,
  state: TransformState
) {
  const firstArg = path.get('arguments')[0];
  if (!firstArg?.isExpression())
    return { canonicalName: undefined, type: undefined };
  const { namespaceName, functionName } = getCalleeNameFromJsxExpressionParam(
    firstArg.node
  );
  const tracked = getTrackedVariable(
    state.scopeTracker,
    namespaceName,
    functionName
  );
  if (
    !firstArg.isIdentifier() ||
    !firstArg.scope.getBinding(firstArg.node.name)
  )
    return tracked;
  const canonicalName = resolveFirstArgGTName(firstArg);
  if (canonicalName)
    return { canonicalName, type: 'generaltranslation' as const };
  return tracked.type === 'generaltranslation'
    ? { canonicalName: undefined, type: undefined }
    : tracked;
}
