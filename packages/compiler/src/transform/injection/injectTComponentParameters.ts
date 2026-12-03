import * as t from '@babel/types';
import {
  getObjectPropertyFromObjectExpression,
  objectPropertyMatchesName,
} from '../../utils/parsing/getObjectPropertyFromObjectExpression';
import { TransformState } from '../../state/types';
import { createErrorLocation } from '../../utils/errors';
import {
  keepUnsplit,
  recordChunkHash,
  recordRuntimeReader,
  recordWrittenHash,
} from '../chunk-translations/chunkTranslationsModule';
import {
  recordSpliceSlot,
  recordUnsplicedSite,
} from '../splice-translations/spliceModuleTransform';

/**
 * Inject parameters into a T component
 */
export function injectTComponentParameters(
  callExpr: t.CallExpression,
  state: TransformState
) {
  // Increment counter (in place of registering the component)
  const identifier = state.stringCollector.incrementCounter();

  // Look up translationJsx
  const translationJsx = state.stringCollector.getTranslationJsx(identifier);
  if (!translationJsx) {
    return;
  }

  // Skip when collection produced no hash (derive context or <Derive>
  // children) — the runtime computes the hash per resolved variant, and an
  // injected empty hash would break the lookup
  if (!translationJsx.hash) {
    recordRuntimeReader(undefined, state);
    recordUnsplicedSite(state, '<T> with derived content');
    return;
  }

  // Get second arg
  if (callExpr.arguments.length < 2 || !callExpr.arguments[1]) {
    state.logger.logError(
      'T component jsx invocation is missing its second argument. Parameter injection failed.' +
        createErrorLocation(callExpr)
    );
    return;
  }
  if (!t.isObjectExpression(callExpr.arguments[1])) {
    state.logger.logError(
      "T component jsx invocation's second argument is not an object expression. Parameter injection failed." +
        createErrorLocation(callExpr)
    );
    return;
  }

  // A build that splices translations passes the slot a <T> reads its translation from, unless a hash was written
  const props = callExpr.arguments[1];
  if (state.settings.spliceTranslations) {
    const placeholder =
      getObjectPropertyFromObjectExpression(props, '_hash') ||
      getObjectPropertyFromObjectExpression(props, '$_hash') ||
      hasComputedKey(props)
        ? undefined
        : recordSpliceSlot(state, translationJsx.hash, 'jsx', null);
    if (placeholder !== undefined) {
      const value = state.settings.spliceTranslations.liveSwitchCallee
        ? t.arrowFunctionExpression([], t.stringLiteral(placeholder))
        : t.stringLiteral(placeholder);
      props.properties.push(t.objectProperty(t.identifier('_spliced'), value));
      return;
    }
    recordUnsplicedSite(state, '<T> with a written hash or computed prop');
  }

  const hash = state.settings.chunkTranslations
    ? recordTHash(callExpr.arguments[1], translationJsx.hash, state)
    : translationJsx.hash;

  // If already has hash set then skip
  if (getObjectPropertyFromObjectExpression(callExpr.arguments[1], '_hash')) {
    return;
  }

  // Inject the parameters into the call expression
  callExpr.arguments[1].properties.push(
    t.objectProperty(t.identifier('_hash'), t.stringLiteral(hash))
  );
}

/**
 * Records the hash the runtime looks a <T> up by ($_hash, then _hash, then
 * the computed hash) for a build with chunk translations. A computed key
 * could carry another, so then the translation stays unsplit. Returns
 * what the compiler writes as the `_hash` of a <T> without one: the computed
 * hash, or the placeholder of its id in a build with hash minification.
 */
function recordTHash(
  props: t.ObjectExpression,
  computedHash: string,
  state: TransformState
): string {
  if (getObjectPropertyFromObjectExpression(props, '$_hash')) {
    return computedHash;
  }
  if (hasComputedKey(props)) {
    keepUnsplit(computedHash, state);
    return computedHash;
  }
  const hashProps = props.properties.filter((prop) =>
    objectPropertyMatchesName(prop, '_hash')
  );
  if (hashProps.length === 0) return recordChunkHash(computedHash, state);
  const [hashProp] = hashProps;
  if (
    hashProps.length === 1 &&
    t.isObjectProperty(hashProp) &&
    t.isStringLiteral(hashProp.value)
  ) {
    recordWrittenHash(hashProp.value.value, state);
  }
  return computedHash;
}

/** Whether a computed key could name a prop the runtime reads by hash. */
function hasComputedKey(props: t.ObjectExpression): boolean {
  return props.properties.some(
    (prop) =>
      !t.isSpreadElement(prop) && prop.computed && !t.isStringLiteral(prop.key)
  );
}
