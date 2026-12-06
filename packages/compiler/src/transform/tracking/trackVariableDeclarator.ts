import { TransformState } from '../../state/types';
import { Scope } from '@babel/traverse';
import { GT_ALL_FUNCTIONS } from '../../utils/constants/gt/constants';
import { resolveCommonJSExport } from '../../utils/constants/resolveIdentifier/isGTComponent';
import * as t from '@babel/types';
import { extractIdentifiersFromLVal } from '../../utils/parsing/extractIdentifiersFromLVal';

/**
 * Track declared variables, which shadow any GT import of the same name.
 * - const T = "Hello"
 */
export function trackVariableDeclarator(
  varDeclarator: t.VariableDeclarator,
  state: TransformState,
  scope: Scope
): void {
  // Ignore non-LVal assignments
  if (!t.isLVal(varDeclarator.id)) {
    return;
  }

  for (const identifier of extractIdentifiersFromLVal(varDeclarator.id)) {
    const binding = scope.getBinding(identifier);
    const canonical = binding?.path.isVariableDeclarator()
      ? resolveCommonJSExport(varDeclarator, identifier, scope)
      : undefined;
    if (canonical)
      state.scopeTracker.trackTranslationVariable(
        identifier,
        canonical as GT_ALL_FUNCTIONS
      );
    else state.scopeTracker.trackRegularVariable(identifier, 'other');
  }
}
