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
  getGlobal: () => T;
  set: (next: T) => void;
  setDefault: (next: T) => void;
  isInitialized: () => boolean;
};

/**
 * Supplies singleton values for code running in one of the provider's scopes,
 * so that one integration can run beside another that owns the slots.
 */
export type SingletonProvider = {
  getScoped: (namespace: string, key: string) => unknown;
};

type SingletonProviders = Record<string, SingletonProvider>;

// Lists the slots of a namespace that hold a value from setDefault().
const DEFAULT_SLOTS = 'defaultSlots';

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

function readScoped(namespace: string, key: string): unknown {
  const providers = Object.values(
    (getExistingNamespace('i18n')?.singletonProviders as
      | SingletonProviders
      | undefined) ?? {}
  );
  for (const provider of providers) {
    const value = provider.getScoped(namespace, key);
    if (value !== undefined && value !== null) return value;
  }
  return undefined;
}

function readSlot(namespace: string, key: string): unknown {
  const value = getExistingNamespace(namespace)?.[key];
  return value === null ? undefined : value;
}

function holdsDefault(ns: Record<string, unknown>, key: string): boolean {
  return (
    (ns[DEFAULT_SLOTS] as Record<string, boolean> | undefined)?.[key] === true
  );
}

/**
 * Creates a global singleton backed by `globalThis.__generaltranslation`.
 *
 * Centralizes the global-registry plumbing and overwrite warning shared by the
 * i18nConfig, i18nCache, i18nStore, and conditionStore singletons. `set()`
 * keeps the first value, except one stored with `setDefault()`.
 *
 * @param namespace - The package namespace bag (e.g. `i18n`, `reactCore`).
 * @param key - The slot within the namespace and the name used in the warning.
 * @param source - Diagnostic source for the overwrite warning.
 * @param notInitialized - Lazily builds the error thrown when read before set.
 * @param scoped - Whether `get()` returns a registered provider's scoped value
 * ahead of the slot. Only readers that accept every integration's value opt in.
 */
export function createGlobalSingleton<T>({
  namespace,
  key,
  source,
  notInitialized,
  scoped = false,
}: {
  namespace: string;
  key: string;
  source: string;
  notInitialized: () => string | Error;
  scoped?: boolean;
}): GlobalSingleton<T> {
  function orThrow(value: unknown): T {
    if (value === undefined) {
      const error = notInitialized();
      throw typeof error === 'string' ? new Error(error) : error;
    }
    return value as T;
  }

  function read(): unknown {
    return (
      (scoped ? readScoped(namespace, key) : undefined) ??
      readSlot(namespace, key)
    );
  }

  function get(): T {
    return orThrow(read());
  }

  function getGlobal(): T {
    return orThrow(readSlot(namespace, key));
  }

  function set(next: T): void {
    const ns = getNamespace(namespace);
    if (ns[key] !== undefined && ns[key] !== next && !holdsDefault(ns, key)) {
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
    delete (ns[DEFAULT_SLOTS] as Record<string, boolean> | undefined)?.[key];
  }

  /** Fills the slot unless `set()` filled it, so that a later `set()` replaces the value. */
  function setDefault(next: T): void {
    const ns = getNamespace(namespace);
    if (readSlot(namespace, key) !== undefined && !holdsDefault(ns, key)) {
      return;
    }
    ns[key] = next as unknown;
    ns[DEFAULT_SLOTS] ??= {};
    (ns[DEFAULT_SLOTS] as Record<string, boolean>)[key] = true;
  }

  function isInitialized(): boolean {
    return read() !== undefined;
  }

  return { get, getGlobal, set, setDefault, isInitialized };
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
