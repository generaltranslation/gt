import { getLocale } from '../request/getLocale';
import type { GTProviderProps } from '../utils/types';
import { Client_GTProvider } from '../utils/client-boundary';
import { getReactI18nCache } from '@generaltranslation/react-core/pure';
import { getI18nConfig, type LocaleKey } from 'gt-i18n/internal';
import { getClientTranslations } from './splitTranslations';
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
    process.env._GENERALTRANSLATION_SPLIT_TRANSLATIONS === 'true'
  ) {
    warnedProviderStreaming = true;
    console.warn(splitTranslationsProviderStreamingWarning);
  }
  const i18nCache = getReactI18nCache();
  const i18nConfig = getI18nConfig();
  const translationRequired = i18nConfig.requiresTranslation({ locale });
  const translations =
    !disableProviderStreaming && translationRequired
      ? getClientTranslations(await i18nCache.loadTranslations(locale))
      : {};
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
