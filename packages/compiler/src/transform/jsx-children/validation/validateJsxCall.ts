import { TransformState } from '../../../state/types';
import type * as t from '@babel/types';
import type { NodePath } from '@babel/traverse';
import {
  createErrorLocation,
  generateDynamicContentErrorMessage,
} from '../../../utils/errors';
import { getCalleeNameFromExpression } from '../../../utils/parsing/getCalleeNameFromExpression';
import { isTrackedJsxCall } from '../../getTrackedVariable';
/**
 * Given a CallExpression, validates that it is a valid JSX call
 */
export function validateJsxCall(
  path: NodePath<t.CallExpression>,
  state: TransformState
): string[] {
  if (isTrackedJsxCall(path, state)) return [];
  const { functionName } = getCalleeNameFromExpression(path.node);
  return [
    generateDynamicContentErrorMessage(
      functionName ? functionName + '()' : undefined
    ) + createErrorLocation(path.node),
  ];
}
