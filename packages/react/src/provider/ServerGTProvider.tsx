import {
  I18nStore,
  PartialI18nStore,
} from '@generaltranslation/react-core/pure';
import { InternalGTProvider } from '@generaltranslation/react-core/components';
import { useRef } from 'react';
import type { SharedGTProviderProps } from './GTProviderProps';

/**
 * Consumes snapshot from server
 * Implementation for server-side only
 */
export function ServerGTProvider({
  locale,
  _partialTranslations,
  ...props
}: SharedGTProviderProps) {
  const i18nStoreRef = useRef<I18nStore | null>(null);
  const translatorRef = useRef<I18nStore | null>(null);
  if (i18nStoreRef.current == null) {
    i18nStoreRef.current = _partialTranslations
      ? new PartialI18nStore()
      : new I18nStore();
    // A partial store translates through another, so a translation it starts never becomes readable to a boundary rendered after it, which the browser hydrates without.
    translatorRef.current = _partialTranslations
      ? new I18nStore()
      : i18nStoreRef.current;
  }

  return (
    <InternalGTProvider
      {...props}
      locale={locale}
      setLocale={noopSetLocale}
      i18nStore={i18nStoreRef.current}
      // Translates during server render, which is impure, because dev hot reload must trigger the translate call on the server to persist translations.
      onMissingTranslation={translatorRef.current!.translate}
    />
  );
}

const noopSetLocale = (_locale: string) => undefined;
