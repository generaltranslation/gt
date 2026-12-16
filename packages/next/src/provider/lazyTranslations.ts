import type { TranslationsSnapshot } from '@generaltranslation/react-core/pure';

type Catalog = TranslationsSnapshot[string];

/** A loader identifies one immutable pack for the lifetime of this locale and scope. */
export function createLazyTranslations(
  locale: string,
  serverCatalog: Catalog | undefined,
  translate: boolean
) {
  const pending = new WeakMap<
    (locale: string) => Promise<Catalog>,
    Promise<Catalog>
  >();
  const listeners = new Set<() => void>();
  const catalog: Catalog = serverCatalog ?? Object.create(null);
  const snapshot = { [locale]: catalog };
  let version = 0;

  return {
    snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getVersion: () => version,
    async join<T>(
      code: Promise<T>,
      load: (locale: string) => Promise<Catalog>
    ): Promise<T> {
      if (serverCatalog || !translate) return code;

      let pack = pending.get(load);
      if (!pack) {
        pack = Promise.resolve()
          .then(() => load(locale))
          .catch((error: unknown) => {
            pending.delete(load);
            throw error;
          });
        pending.set(load, pack);
      }
      const [module, entries] = await Promise.all([code, pack]);
      let changed = false;
      for (const [hash, content] of Object.entries(entries)) {
        if (!Object.hasOwn(catalog, hash)) {
          catalog[hash] = content;
          changed = true;
        }
      }
      if (changed) {
        version++;
        for (const notify of listeners) notify();
      }
      return module;
    },
  };
}
