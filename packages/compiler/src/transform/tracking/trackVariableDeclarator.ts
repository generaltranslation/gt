import { TransformState } from '../../state/types';
import * as t from '@babel/types';
import { extractIdentifiersFromLVal } from '../../utils/parsing/extractIdentifiersFromLVal';
import {
  GT_FUNCTIONS_TO_CALLBACKS,
  GT_ALL_FUNCTIONS,
} from '../../utils/constants/gt/constants';
import {
  isGTFunctionWithCallbacks,
  isGTImportSource,
} from '../../utils/constants/gt/helpers';
import { getTrackedVariable } from '../getTrackedVariable';
import { getCalleeNameFromExpressionWrapper } from '../../utils/parsing/getCalleeNameFromExpressionWrapper';
import { createErrorLocation } from '../../utils/errors';
import { ScopeTracker } from '../../state/ScopeTracker';

/**
 * Track variable assignments.
 * - Track callback variables (via translation function invocations: useGT, useTranslations, useMessages, etc.)
 * - Track overriding variables
 *
 * GT callbacks:
 * - const gt = useGT()
 *
 * Overriding variables:
 * - const gt = msg("hello");
 * - const gt = "Hello"
 */
export function trackVariableDeclarator(
  varDeclarator: t.VariableDeclarator,
  state: TransformState
): void {
  // Ignore non-LVal assignments
  if (!t.isLVal(varDeclarator.id)) {
    return;
  }

  // CommonJS imports of a GT library, tracked like their ESM counterparts so
  // both module systems serialize (and hash) the same source identically:
  //   const { T, Plural: Choice } = require('gt-next')
  //   const T = require('gt-next').T
  if (trackCommonJSImport(varDeclarator, state.scopeTracker)) {
    return;
  }

  // Get function name from callee
  const { namespaceName, functionName } = getCalleeNameFromExpressionWrapper(
    varDeclarator.init
  );
  if (!functionName) {
    handleOverridingVariable(
      varDeclarator as t.VariableDeclarator & { id: t.LVal },
      state.scopeTracker
    );
    return;
  }

  // Get the canonical function name
  const { canonicalName, type } = getTrackedVariable(
    state.scopeTracker,
    namespaceName,
    functionName
  );
  if (!canonicalName) {
    handleOverridingVariable(
      varDeclarator as t.VariableDeclarator & { id: t.LVal },
      state.scopeTracker
    );
    return;
  }

  // Track:
  // (1) GT callback functions
  // (2) Variables with overriding names
  if (
    type !== 'generaltranslation' ||
    !isGTFunctionWithCallbacks(canonicalName)
  ) {
    handleOverridingVariable(
      varDeclarator as t.VariableDeclarator & { id: t.LVal },
      state.scopeTracker
    );
    return;
  }

  // Extract identifiers from the LVal
  const identifiers = extractIdentifiersFromLVal(varDeclarator.id);

  // Track GT functions with callbacks (useGT, useTranslations, useMessages, etc.)
  const callbackFunctionName = GT_FUNCTIONS_TO_CALLBACKS[canonicalName];

  // There can only be one callback defined for const gt = useGT()
  if (identifiers.length !== 1) {
    state.errorTracker.addError(
      'Multiple identifiers found for GT function with callbacks: ${canonicalName}. Variable tracking failed.' +
        createErrorLocation(varDeclarator.id)
    );
    return;
  }
  const identifier = identifiers[0];

  // Increment the counter
  const counterId = state.stringCollector.incrementCounter();

  // Track as a callback variables
  state.scopeTracker.trackTranslationCallbackVariable(
    identifier,
    callbackFunctionName,
    counterId
  );
}

/* =============================== */
/* Helper Functions */
/* =============================== */

function handleOverridingVariable(
  varDeclarator: t.VariableDeclarator & { id: t.LVal },
  scopeTracker: ScopeTracker
): void {
  // Extract identifiers from the LVal
  const identifiers = extractIdentifiersFromLVal(varDeclarator.id);

  // Track as an overriding variable
  for (const identifier of identifiers) {
    scopeTracker.trackRegularVariable(identifier, 'other');
  }
}

/**
 * True for a `require('<gt library>')` call, i.e. the CommonJS counterpart of
 * an ESM import source. Only exact library (sub)paths count — an unrelated
 * package that merely starts with the same text (`gt-next-widgets`) does not.
 */
function isGTRequireCall(
  node: t.Node | null | undefined
): node is t.CallExpression {
  if (!node || !t.isCallExpression(node)) return false;
  if (!t.isIdentifier(node.callee, { name: 'require' })) return false;
  const [source] = node.arguments;
  return t.isStringLiteral(source) && isGTImportSource(source.value);
}

/**
 * Track CommonJS requires of a GT library, mirroring `trackImportDeclaration`:
 * destructured (`const { T, Plural: Choice } = require('gt-next')`) and
 * member-access (`const T = require('gt-next').T`) bindings become
 * translation variables, so a tag they bind serializes the same as with an
 * ESM import and the CLI-registered hash matches the compiled one.
 *
 * Returns true when the declarator was recognized as a GT CommonJS import.
 */
function trackCommonJSImport(
  varDeclarator: t.VariableDeclarator,
  scopeTracker: ScopeTracker
): boolean {
  const { id, init } = varDeclarator;

  // const { T } = require('gt-next')  /  const { T: Alias } = require('gt-next')
  if (t.isObjectPattern(id) && isGTRequireCall(init)) {
    let tracked = false;
    for (const property of id.properties) {
      if (
        t.isObjectProperty(property) &&
        !property.computed &&
        t.isIdentifier(property.key) &&
        t.isIdentifier(property.value)
      ) {
        scopeTracker.trackTranslationVariable(
          property.value.name,
          property.key.name as GT_ALL_FUNCTIONS,
          0
        );
        tracked = true;
      }
    }
    return tracked;
  }

  // const T = require('gt-next').T
  if (
    t.isIdentifier(id) &&
    t.isMemberExpression(init) &&
    !init.computed &&
    isGTRequireCall(init.object) &&
    t.isIdentifier(init.property)
  ) {
    scopeTracker.trackTranslationVariable(
      id.name,
      init.property.name as GT_ALL_FUNCTIONS,
      0
    );
    return true;
  }

  return false;
}
