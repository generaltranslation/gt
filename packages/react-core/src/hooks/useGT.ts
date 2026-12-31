import { useMemo } from 'react';
import type { GT } from 'gt-i18n';
import { createGT } from 'gt-i18n/internal';
import { useTranslationResolver } from './lookup';
import { lookupUnderProvider } from '../i18n-store/utils/translations';
import { useTranslationsSnapshot } from '../i18n-store/useI18nStore';
import { useTranslationConditions } from './utils';

/**
 * Returns a GT bound to the render locale. It reads the provider's
 * translations snapshot; outside production it then reads the I18nCache, and
 * in dev hot reload sends misses for runtime translation and re-renders when
 * they arrive. Other misses render the source.
 *
 * @example
 * const t = useGT();
 * t`Hello, ${{ name }}!`;
 */
export function useGT(): GT {
  const translationsSnapshot = useTranslationsSnapshot();
  const { locale, shouldTranslate } =
    useTranslationConditions(translationsSnapshot);
  const resolveTranslation = useTranslationResolver(shouldTranslate);
  return useMemo(
    () =>
      createGT({
        getLocale: () => locale,
        lookupTranslation: lookupUnderProvider(
          locale,
          translationsSnapshot,
          (tree, options) =>
            resolveTranslation({
              locale: options.$locale,
              content: tree,
              options,
            })
        ),
      }),
    [locale, resolveTranslation, translationsSnapshot]
  );
}
