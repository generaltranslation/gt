import { TransformState } from '../../state/types';
import { Scope } from '@babel/traverse';
import { GT_OTHER_FUNCTIONS } from '../../utils/constants/gt/constants';
import { isGTComponent } from '../../utils/constants/gt/helpers';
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
    const canonical = resolveCommonJSExport(varDeclarator, identifier, scope);
    if (
      canonical &&
      (isGTComponent(canonical) || canonical === GT_OTHER_FUNCTIONS.derive)
    ) {
      state.scopeTracker.trackTranslationVariable(identifier, canonical);
    } else state.scopeTracker.trackRegularVariable(identifier, 'other');
  }
}
