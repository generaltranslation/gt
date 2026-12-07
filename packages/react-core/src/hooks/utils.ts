import type { LocaleProperties } from '@generaltranslation/format';
import { useMemo } from 'react';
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
export function useTranslationConditions(): {
  locale: string;
  shouldTranslate: boolean;
} {
  const locale = useLocale();
  return {
    locale,
    shouldTranslate: getI18nConfig().requiresTranslation({ locale }),
  };
}

export function useLocaleProperties(locale: string): LocaleProperties {
  return useMemo(() => getI18nConfig().getLocaleProperties(locale), [locale]);
}

export function useLocaleDirection(locale?: string): 'ltr' | 'rtl' {
  const currentLocale = useLocale();
  const resolvedLocale = locale ?? currentLocale;
  return useMemo(
    () => getI18nConfig().getLocaleDirection(resolvedLocale),
    [resolvedLocale]
  );
}
