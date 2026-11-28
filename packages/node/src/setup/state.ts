import { AsyncLocalStorage } from 'node:async_hooks';
import { createDiagnosticMessage } from 'generaltranslation/internal';
import {
  createGlobalSingleton,
  registerSingletonProvider,
  type I18nCache,
  type I18nConfig,
  type SingletonProvider,
} from 'gt-i18n/internal';
import type { AsyncConditionStore } from '../async-i18n-cache/AsyncConditionStore';

type NodeState = {
  i18nConfig: I18nConfig;
  i18nCache: I18nCache<string>;
  conditionStore: AsyncConditionStore;
};

type NodeRuntime = {
  scope: AsyncLocalStorage<Partial<NodeState>>;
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

// Checks the namespace first, because reading the runtime reads the node namespace through this provider.
const provider: SingletonProvider = {
  getScoped: (namespace, key) =>
    namespace === 'i18n'
      ? readState(getRuntime().scope.getStore(), key)
      : undefined,
  getDefault: (namespace, key) =>
    namespace === 'i18n' ? readState(getRuntime().state, key) : undefined,
};

function getRuntime(): NodeRuntime {
  if (!runtimeSingleton.isInitialized()) {
    runtimeSingleton.set({ scope: new AsyncLocalStorage() });
  }
  return runtimeSingleton.get();
}

export function setNodeState(next: NodeState): void {
  getRuntime().state = next;
  registerSingletonProvider('gt-node', provider);
}

export function getNodeState(): NodeState | undefined {
  return getRuntime().state;
}

export function runInNodeState<T>(current: Partial<NodeState>, fn: () => T): T {
  registerSingletonProvider('gt-node', provider);
  return getRuntime().scope.run(current, fn);
}

function readState(
  current: Partial<NodeState> | undefined,
  key: string
): unknown {
  switch (key) {
    case 'i18nConfig':
      return current?.i18nConfig;
    case 'i18nCache':
      return current?.i18nCache;
    case 'conditionStore':
      return current?.conditionStore;
    default:
      return undefined;
  }
}
