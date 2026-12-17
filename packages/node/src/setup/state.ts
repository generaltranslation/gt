import { AsyncLocalStorage } from 'node:async_hooks';
import { createDiagnosticMessage } from 'generaltranslation/internal';
import {
  createGlobalSingleton,
  registerSingletonProvider,
  setDefaultI18nCache,
  setDefaultI18nConfig,
  type I18nCache,
  type I18nConfig,
  type SingletonProvider,
} from 'gt-i18n/internal';
import type { AsyncConditionStore } from '../async-i18n-cache/AsyncConditionStore';
import { setDefaultAsyncConditionStore } from '../async-i18n-cache/singleton-operations';

type NodeState = {
  i18nConfig: I18nConfig;
  i18nCache: I18nCache<string>;
  conditionStore: AsyncConditionStore;
};

type NodeRuntime = {
  scope: AsyncLocalStorage<NodeState>;
  state?: NodeState;
};

const runtimeSingleton = createGlobalSingleton<NodeRuntime>({
  namespace: 'node',
  key: 'runtime',
  source: 'gt-node',
  notInitialized: () =>
    createDiagnosticMessage({
      source: 'gt-node',
      severity: 'Error',
      whatHappened: 'Cannot read gt-node state before it has been created',
    }),
});

const provider: SingletonProvider = {
  getScoped: (namespace, key) =>
    namespace === 'i18n'
      ? readState(getRuntime().scope.getStore(), key)
      : undefined,
};

function getRuntime(): NodeRuntime {
  if (!runtimeSingleton.isInitialized()) {
    runtimeSingleton.set({ scope: new AsyncLocalStorage() });
  }
  return runtimeSingleton.get();
}

/**
 * Stores gt-node's state for every copy of gt-node, and fills the shared slots
 * with it until another integration sets its own.
 */
export function setNodeState(next: NodeState): void {
  getRuntime().state = next;
  registerSingletonProvider('gt-node', provider);
  setDefaultI18nConfig(next.i18nConfig);
  setDefaultI18nCache(next.i18nCache);
  setDefaultAsyncConditionStore(next.conditionStore);
}

/**
 * Returns the state of the active withGT() scope, or else the latest state.
 */
export function getActiveNodeState(): NodeState | undefined {
  const runtime = getRuntime();
  return runtime.scope.getStore() ?? runtime.state;
}

export function runInNodeState<T>(state: NodeState, fn: () => T): T {
  return getRuntime().scope.run(state, fn);
}

function readState(state: NodeState | undefined, key: string): unknown {
  switch (key) {
    case 'i18nConfig':
      return state?.i18nConfig;
    case 'i18nCache':
      return state?.i18nCache;
    case 'conditionStore':
      return state?.conditionStore;
    default:
      return undefined;
  }
}
