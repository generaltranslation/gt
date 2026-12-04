import { getAsyncConditionStore } from '../async-i18n-cache/singleton-operations';
import { getActiveNodeState, runInNodeState } from './state';

/**
 * This function wraps entry points to provide GT context
 */
export function withGT<T>(locale: string, fn: () => T): T {
  const state = getActiveNodeState();
  if (!state) {
    return getAsyncConditionStore().run<T>(locale, fn);
  }
  return runInNodeState(state, () => state.conditionStore.run(locale, fn));
}
