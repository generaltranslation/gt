import { getGTContext } from '@generaltranslation/react-core/components';
import { getI18nConfig } from 'gt-i18n/internal';
import {
  useContext,
  useDeferredValue,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
  type ContextType,
} from 'react';
import { createGtNextDiagnostic } from '../errors/diagnostics';
import { createLazyTranslations } from './lazyTranslations';
import type { TranslationsSnapshot } from '@generaltranslation/react-core/pure';

export function useProvider(): NonNullable<
  ContextType<ReturnType<typeof getGTContext>>
> {
  const provider = useContext(getGTContext());
  if (!provider)
    throw new Error(
      createGtNextDiagnostic({
        severity: 'Error',
        whatHappened: 'Lazy translations need a GTProvider',
        fix: 'Render GTLazyTranslations under GTProvider',
      })
    );
  return provider;
}

/** Experimental, for a single locale and immutable catalog per mount. */
export function GTLazyTranslations({
  children,
  serverCatalog,
}: {
  children?: ReactNode;
  serverCatalog?: TranslationsSnapshot[string];
}) {
  const parent = useProvider();
  const { locale } = parent;
  const store = useMemo(
    () =>
      createLazyTranslations(
        locale,
        serverCatalog,
        getI18nConfig().requiresTranslation({ locale })
      ),
    [locale, serverCatalog]
  );
  // An urgent context update can discard the server DOM of a still-hydrating Suspense boundary.
  const version = useDeferredValue(
    useSyncExternalStore(store.subscribe, store.getVersion, store.getVersion)
  );
  const value = useMemo(
    () => ({
      ...parent,
      lazyTranslations: store,
      translationsSnapshot: parent.translationsSnapshot && {
        ...parent.translationsSnapshot,
      },
    }),
    [parent, store, version]
  );
  const Context = getGTContext();
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/** Join a projected dynamic import with its locale loader before using the module. */
export function useGTImport() {
  const { lazyTranslations } = useProvider();
  if (!lazyTranslations)
    throw new Error(
      createGtNextDiagnostic({
        severity: 'Error',
        whatHappened: 'useGTImport needs a translation scope',
        fix: 'Render the component under GTLazyTranslations',
      })
    );
  return lazyTranslations.join;
}
