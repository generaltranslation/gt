import { getLocale } from '../request/getLocale';
import { isValidElement, type ReactNode } from 'react';
import type { GTProviderProps, GTSegmentProps } from '../utils/types';
import { Client_GTProvider, Client_GTSegment } from '../utils/client-boundary';
import { getReactI18nCache } from '@generaltranslation/react-core/pure';
import { getI18nConfig, type LocaleKey } from 'gt-i18n/internal';
import { getClientTranslations } from './splitTranslations';
import {
  invalidSegmentPropsError,
  rootSegmentError,
  splitTranslationsProviderStreamingWarning,
} from '../errors/createErrors';
import { GTSegment } from './GTSegment';

let warnedProviderStreaming = false;

/** The props the client GTProvider receives from the RSC GTProvider. */
export async function getGTProviderProps(
  locale: LocaleKey,
  disableProviderStreaming = false,
  children?: ReactNode
) {
  const explicit = process.env._GENERALTRANSLATION_EXPLICIT_SEGMENTS === 'true';
  const root =
    explicit &&
    isValidElement<GTSegmentProps>(children) &&
    children.type === GTSegment &&
    children.props.experimentalScope === 'root'
      ? children
      : undefined;
  if (root && 'translations' in root.props) {
    throw new Error(invalidSegmentPropsError);
  }
  if (explicit && (root !== undefined) !== disableProviderStreaming) {
    throw new Error(rootSegmentError);
  }
  if (
    disableProviderStreaming &&
    !explicit &&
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
    (!disableProviderStreaming || explicit) && translationRequired
      ? getClientTranslations(await i18nCache.loadTranslations(locale))
      : {};
  return {
    supportsLocaleRefresh:
      process.env._GENERALTRANSLATION_LOCALE_REFRESH_SUPPORTED === 'true',
    locale,
    translations: { [locale]: root ? {} : translations },
    children: root ? (
      <Client_GTSegment
        key={root.key ?? undefined}
        locale={locale}
        translations={translations}
      >
        {root.props.children}
      </Client_GTSegment>
    ) : (
      children
    ),
  };
}

export async function GTProvider({
  children,
  disableProviderStreaming,
}: GTProviderProps) {
  return (
    <Client_GTProvider
      {...await getGTProviderProps(
        await getLocale(),
        disableProviderStreaming,
        children
      )}
    />
  );
}
