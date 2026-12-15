import { getLocale } from '../request/getLocale';
import type { GTProviderProps } from '../utils/types';
import { Client_GTProvider } from '../utils/client-boundary';
import type { LocaleKey } from 'gt-i18n/internal';
import { loadRootTranslations } from './splitTranslations';
import { splitTranslationsProviderStreamingWarning } from '../errors/createErrors';

let warnedProviderStreaming = false;

/** The props the client GTProvider receives from the RSC GTProvider. */
export async function getGTProviderProps(
  locale: LocaleKey,
  disableProviderStreaming = false
) {
  if (
    disableProviderStreaming &&
    !warnedProviderStreaming &&
    process.env._GENERALTRANSLATION_EXPLICIT_SEGMENTS !== 'true' &&
    process.env._GENERALTRANSLATION_SPLIT_TRANSLATIONS === 'true'
  ) {
    warnedProviderStreaming = true;
    console.warn(splitTranslationsProviderStreamingWarning);
  }
  const translations = disableProviderStreaming
    ? {}
    : await loadRootTranslations(locale);
  return {
    supportsLocaleRefresh:
      process.env._GENERALTRANSLATION_LOCALE_REFRESH_SUPPORTED === 'true',
    locale,
    translations: { [locale]: translations },
  };
}

export async function GTProvider({
  children,
  disableProviderStreaming,
}: GTProviderProps) {
  return (
    <Client_GTProvider
      {...await getGTProviderProps(await getLocale(), disableProviderStreaming)}
    >
      {children}
    </Client_GTProvider>
  );
}
