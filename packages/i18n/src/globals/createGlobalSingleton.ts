import { createDiagnosticMessage } from 'generaltranslation/internal';
import {
  getGeneralTranslationLogLevel,
  isDebugLogLevel,
} from '../logs/logLevel';

/**
 * Shared global registry stored on `globalThis.__generaltranslation`. Each
 * package namespace (e.g. `i18n`, `reactCore`) owns a bag of singleton slots.
 */
type SingletonRegistry = Record<string, Record<string, unknown> | undefined>;

type GlobalWithRegistry = {
  __generaltranslation?: SingletonRegistry;
};

type DebugLoggingConfig = {
  isDebugLoggingEnabled: () => boolean;
};

function getNamespace(namespace: string): Record<string, unknown> {
  const globalObj = globalThis as unknown as GlobalWithRegistry;
  globalObj.__generaltranslation ??= {};
  // TODO: Consider checking package versions and using a compatibility matrix before sharing global singletons.
  globalObj.__generaltranslation[namespace] ??= {};
  return globalObj.__generaltranslation[namespace]!;
}

function getExistingNamespace(
  namespace: string
): Record<string, unknown> | undefined {
  const globalObj = globalThis as unknown as GlobalWithRegistry;
  return globalObj.__generaltranslation?.[namespace];
}

export type GlobalSingleton<T> = {
  get: () => T;
  set: (next: T) => void;
  isInitialized: () => boolean;
};

/**
 * Supplies singleton values without writing them to the global registry, so
 * that one integration can run beside another that owns the slots.
 */
export type SingletonProvider = {
  /** Returns the value for code running in one of the provider's scopes, ahead of the global slot. */
  getScoped: (namespace: string, key: string) => unknown;
  /** Returns the value to use while the global slot is empty. */
  getDefault: (namespace: string, key: string) => unknown;
};

type SingletonProviders = Record<string, SingletonProvider>;

/**
 * Registers `provider` under `id` for every singleton, including those of other
 * copies of this package, which share the global registry. Registering an `id`
 * again replaces its provider.
 */
export function registerSingletonProvider(
  id: string,
  provider: SingletonProvider
): void {
  const ns = getNamespace('i18n');
  ns.singletonProviders ??= {};
  (ns.singletonProviders as SingletonProviders)[id] = provider;
}

function readSlot(namespace: string, key: string): unknown {
  const providers = Object.values(
    (getExistingNamespace('i18n')?.singletonProviders as
      | SingletonProviders
      | undefined) ?? {}
  );
  for (const provider of providers) {
    const value = provider.getScoped(namespace, key);
    if (value !== undefined && value !== null) return value;
  }
  const value = getExistingNamespace(namespace)?.[key];
  if (value !== undefined && value !== null) return value;
  for (const provider of providers) {
    const fallback = provider.getDefault(namespace, key);
    if (fallback !== undefined && fallback !== null) return fallback;
  }
  return undefined;
}

/**
 * Creates a global singleton backed by `globalThis.__generaltranslation`.
 *
 * Centralizes the global-registry plumbing and overwrite warning shared by the
 * i18nConfig, i18nCache, i18nStore, and conditionStore singletons. Reads take a
 * registered provider's scoped value first, then the slot, then a provider's
 * default value.
 *
 * @param namespace - The package namespace bag (e.g. `i18n`, `reactCore`).
 * @param key - The slot within the namespace and the name used in the warning.
 * @param source - Diagnostic source for the overwrite warning.
 * @param notInitialized - Lazily builds the error thrown when read before set.
 */
export function createGlobalSingleton<T>({
  namespace,
  key,
  source,
  notInitialized,
}: {
  namespace: string;
  key: string;
  source: string;
  notInitialized: () => string | Error;
}): GlobalSingleton<T> {
  function get(): T {
    const value = readSlot(namespace, key);
    if (value === undefined) {
      const error = notInitialized();
      throw typeof error === 'string' ? new Error(error) : error;
    }
    return value as T;
  }

  function set(next: T): void {
    const ns = getNamespace(namespace);
    if (ns[key] !== undefined && ns[key] !== next) {
      if (shouldLogDebugWarnings()) {
        console.warn(
          createDiagnosticMessage({
            source,
            severity: 'Warning',
            whatHappened: `Global ${key} singleton instance was already initialized`,
          })
        );
      }
      return;
    }
    ns[key] = next as unknown;
  }

  function isInitialized(): boolean {
    return readSlot(namespace, key) !== undefined;
  }

  return { get, set, isInitialized };
}

function shouldLogDebugWarnings(): boolean {
  const config = readSlot('i18n', 'i18nConfig');
  if (hasDebugLoggingConfig(config)) {
    return config.isDebugLoggingEnabled();
  }
  return isDebugLogLevel(getGeneralTranslationLogLevel());
}

function hasDebugLoggingConfig(value: unknown): value is DebugLoggingConfig {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Partial<DebugLoggingConfig>).isDebugLoggingEnabled ===
      'function'
  );
}
