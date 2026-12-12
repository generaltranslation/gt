import type { NodePath } from '@babel/traverse';
import * as t from '@babel/types';
import { isReactFunction } from '../utils/constants/react/helpers';
import { REACT_IMPORT_SOURCES } from '../utils/constants/react/constants';
import { isGTComponent } from '../utils/constants/gt/helpers';
import type { TransformState } from '../state/types';
import { resolveFirstArgGTName } from '../utils/constants/resolveIdentifier/isGTComponent';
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

export function getMemberCallee(
  callee: t.CallExpression['callee']
): t.MemberExpression | undefined {
  // TypeScript emits (0, module.fn)(...) to call the runtime without a receiver.
  const member =
    t.isSequenceExpression(callee) &&
    callee.expressions.length === 2 &&
    t.isNumericLiteral(callee.expressions[0], { value: 0 })
      ? callee.expressions[1]
      : callee;
  return t.isMemberExpression(member) ? member : undefined;
}

export function isTrackedJsxCall(
  path: NodePath<t.CallExpression>,
  state: TransformState
): boolean {
  const { callee } = path.node;
  if (t.isIdentifier(callee)) {
    const tracked = state.scopeTracker.getVariable(callee.name);
    return tracked?.type === 'react' && isReactFunction(tracked.canonicalName);
  }

  const member = getMemberCallee(callee);
  if (
    !member ||
    member.computed ||
    !t.isIdentifier(member.object) ||
    !t.isIdentifier(member.property) ||
    !isReactFunction(member.property.name)
  )
    return false;
  const binding = path.scope.getBinding(member.object.name);
  if (!binding?.constant || !binding.path.isVariableDeclarator()) return false;
  const { id, init } = binding.path.node;
  if (
    !t.isIdentifier(id) ||
    !t.isCallExpression(init) ||
    !t.isIdentifier(init.callee, { name: 'require' }) ||
    init.arguments.length !== 1 ||
    binding.path.scope.getBinding('require')
  )
    return false;
  const [source] = init.arguments;
  return (
    t.isStringLiteral(source) &&
    (source.value === REACT_IMPORT_SOURCES.JSX_RUNTIME ||
      source.value === REACT_IMPORT_SOURCES.JSX_DEV_RUNTIME)
  );
}

/** Resolves JSX component imports at the use, including assignments earlier in that scope. */
export function getTrackedJsxComponent(
  path: NodePath<t.CallExpression>,
  state: TransformState
) {
  const firstArg = path.get('arguments')[0];
  if (!firstArg?.isExpression() || firstArg.isStringLiteral())
    return { canonicalName: undefined, type: undefined };
  const canonicalName = resolveFirstArgGTName(firstArg);
  if (canonicalName && isGTComponent(canonicalName))
    return { canonicalName, type: 'generaltranslation' as const };
  if (firstArg.isIdentifier()) {
    const tracked = getTrackedVariable(
      state.scopeTracker,
      null,
      firstArg.node.name
    );
    if (
      tracked.type !== 'generaltranslation' ||
      !firstArg.scope.getBinding(firstArg.node.name)
    )
      return tracked;
  }
  return { canonicalName: undefined, type: undefined };
}
