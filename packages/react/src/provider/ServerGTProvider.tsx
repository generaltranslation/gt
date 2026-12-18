import {
  I18nStore,
  lookupTranslation,
} from '@generaltranslation/react-core/pure';
import { InternalGTProvider } from '@generaltranslation/react-core/components';
import { useRef } from 'react';
import type { SharedGTProviderProps } from './GTProviderProps';

/**
 * Reads only its provider's translations, without the base store's fallback to
 * the shared translations cache. On the server that cache holds every
 * translation any request loaded, while the browser's holds only what its
 * providers were sent. For example, gt-next's
 * `<GTProvider disableProviderStreaming>` sends client components none of the
 * locale's translations, but server components still load all of them into
 * the cache. With the fallback, a client component outside every `<GTSegment>`
 * would render translated on the server and as source text in the browser,
 * and fail to hydrate. Once `I18nStore` is development only, production reads
 * only the provider's translations anyway, and this class should be removed
 * from production builds with it.
 */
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
