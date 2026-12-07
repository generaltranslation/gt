import { useMemo } from 'react';
import type { M } from 'gt-i18n';
import { createMessages } from 'gt-i18n/internal';
import { useTrackedTranslationResolver } from './external-store/useTrackedTranslationResolver';
import { lookupUnderProvider } from '../i18n-store/utils/translations';
import { useTranslationsSnapshot } from '../i18n-store/useI18nStore';
import { useTranslationConditions } from './utils';

/**
 * Returns an m bound to the render locale, which renders messages from msg().
 * Like useGT(), it reads the provider's translations snapshot, then the
 * I18nCache, and in dev hot reload sends misses for runtime translation.
 *
 * @example
 * const m = useMessages();
 * m(msg`Hello, ${{ name }}!`);
 */
export function useMessages(): M {
  const { locale, shouldTranslate } = useTranslationConditions();
  const resolveTranslation = useTrackedTranslationResolver(shouldTranslate);
  const translationsSnapshot = useTranslationsSnapshot();
  return useMemo(
    () =>
      createMessages({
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
