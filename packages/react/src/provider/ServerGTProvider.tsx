import {
  I18nStore,
  lookupTranslation,
} from '@generaltranslation/react-core/pure';
import { InternalGTProvider } from '@generaltranslation/react-core/components';
import { useRef } from 'react';
import type { SharedGTProviderProps } from './GTProviderProps';

/** Reads only its provider's translations: the shared server cache holds what any request loaded, which the browser hydrates without. */
class ServerI18nStore extends I18nStore {
  getTranslateSnapshot: I18nStore['getTranslateSnapshot'] = (
    lookup,
    translationsSnapshot = {}
  ) => lookupTranslation(translationsSnapshot, lookup);
}

/**
 * Consumes snapshot from server
 * Implementation for server-side only
 */
export function ServerGTProvider({ locale, ...props }: SharedGTProviderProps) {
  const i18nStoreRef = useRef<ServerI18nStore | null>(null);
  if (i18nStoreRef.current == null) {
    i18nStoreRef.current = new ServerI18nStore();
  }

  return (
    <InternalGTProvider
      {...props}
      locale={locale}
      setLocale={noopSetLocale}
      i18nStore={i18nStoreRef.current}
      // Translates during server render, which is impure, because dev hot reload must trigger the translate call on the server to persist translations.
      onMissingTranslation={i18nStoreRef.current.translate}
    />
  );
}

const noopSetLocale = (_locale: string) => undefined;
