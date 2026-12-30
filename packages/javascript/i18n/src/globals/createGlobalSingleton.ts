/**
 * Shared global registry stored on `globalThis.__generaltranslation`. Each
 * package namespace (e.g. `i18n`, `reactCore`) owns a bag of singleton slots.
 */
type SingletonRegistry = Record<string, Record<string, unknown> | undefined>;

type GlobalWithRegistry = {
  __generaltranslation?: SingletonRegistry;
};

// Other bundles may have initialized the registry or a namespace with {}.
// Only own properties are slots, even for keys such as `__proto__`.
function readOwn<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(record, key)
    ? record[key]
    : undefined;
}

function writeOwn<T>(record: object, key: string, value: T): T {
  Object.defineProperty(record, key, {
    value,
    configurable: true,
    enumerable: true,
    writable: true,
  });
  return value;
}

export type GlobalSingleton<T> = {
  get: () => T;
  set: (next: T) => void;
  isInitialized: () => boolean;
};

/**
 * Creates a global singleton backed by `globalThis.__generaltranslation`.
 *
 * Centralizes the global-registry plumbing shared by the i18nConfig,
 * i18nCache, i18nStore, and conditionStore singletons.
 *
 * `set()` replaces the stored instance, so a caller that must keep the first
 * one checks `isInitialized()` before it calls `set()`.
 *
 * @param namespace - The package namespace bag (e.g. `i18n`, `reactCore`).
 * @param key - The slot within the namespace.
 * @param notInitialized - Lazily builds the error thrown when read before set.
 */
export function createGlobalSingleton<T>({
  namespace,
  key,
  notInitialized,
}: {
  namespace: string;
  key: string;
  notInitialized: () => string | Error;
}): GlobalSingleton<T> {
  const globalObj = globalThis as unknown as GlobalWithRegistry;
  let ownSlots: Record<string, unknown> | undefined;

  function slots(): Record<string, unknown> {
    const registry = (globalObj.__generaltranslation ??= {});
    const bag =
      readOwn(registry, namespace) ??
      writeOwn<Record<string, unknown>>(
        registry,
        namespace,
        Object.create(null)
      );
    ownSlots = Object.getPrototypeOf(bag) === null ? bag : undefined;
    return bag;
  }

  function read() {
    // A null-prototype bag needs no per-message ownership checks while it remains installed.
    if (ownSlots && globalObj.__generaltranslation?.[namespace] === ownSlots)
      return ownSlots[key];
    return readOwn(slots(), key);
  }

  function get(): T {
    const value = read();
    if (value === undefined || value === null) {
      const error = notInitialized();
      throw typeof error === 'string' ? new Error(error) : error;
    }
    return value as T;
  }

  function set(next: T): void {
    writeOwn(slots(), key, next);
  }

  function isInitialized(): boolean {
    const value = read();
    return value !== undefined && value !== null;
  }

  return { get, set, isInitialized };
}
