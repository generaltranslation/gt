import type { LocaleProperties } from '@generaltranslation/format';
import { useMemo } from 'react';
import type { ProviderTranslations } from '../context/context';
import { useLocale } from './condition-store';
import { getFormatLocales } from './utils/getFormatLocales';
import { getI18nConfig } from 'gt-i18n/internal';

export function useFormatLocales(): string[] {
  const locale = useLocale();
  return useMemo(() => getFormatLocales(locale), [locale]);
}

export function useShouldTranslate(): boolean {
  const locale = useLocale();
  return getI18nConfig().requiresTranslation({ locale });
}

/**
 * Resolves the condition values shared by translation hooks once per render.
 */
export function useTranslationConditions(snapshot: ProviderTranslations): {
  locale: string;
  shouldTranslate: boolean;
} {
  const locale = useLocale();
  const config = getI18nConfig();
  // A source-only lookup formats the message in the locale passed to the renderer.
  if (snapshot === null) {
    return { locale: config.getDefaultLocale(), shouldTranslate: false };
  }
  return { locale, shouldTranslate: config.requiresTranslation({ locale }) };
}

/**
 * Returns display names, codes, script, region, and emoji metadata for a BCP 47 locale.
 *
 * @param locale - BCP 47 locale code to inspect (for example, 'de-AT' or 'zh-Hans').
 */
export function useLocaleProperties(locale: string): LocaleProperties {
  return useMemo(() => getI18nConfig().getLocaleProperties(locale), [locale]);
}

/**
 * Returns the text direction ('ltr' or 'rtl') for the active or specified locale.
 *
 * @param locale - BCP 47 locale code to evaluate. Defaults to the active locale except in gt-react Server Components.
 */
export function useLocaleDirection(locale?: string): 'ltr' | 'rtl' {
  const currentLocale = useLocale();
  const resolvedLocale = locale ?? currentLocale;
  return useMemo(
    () => getI18nConfig().getLocaleDirection(resolvedLocale),
    [resolvedLocale]
  );
}
