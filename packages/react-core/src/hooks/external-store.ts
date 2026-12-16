import { useGTContext } from '../context/context';
import { lookupTranslation } from '../i18n-store/utils/translations';
import { useCallback, useSyncExternalStore } from 'react';
import type { Content } from '@generaltranslation/format';
import type {
  TranslateLookup,
  TranslateSnapshot,
} from '../i18n-store/storeTypes';
import {
  useI18nStore,
  useTranslationsSnapshot,
} from '../i18n-store/useI18nStore';
import { isDevHotReloadEnabled } from 'gt-i18n/internal';
import { useHandleMissingTranslation } from './utils/missing-translation';

const noopUnsubscribe = () => {};

export function useTranslate<T extends Content>(
  lookup: TranslateLookup<T> | undefined
): TranslateSnapshot<T> {
  const i18nStore = useI18nStore();
  const lazy = useGTContext()?.lazyTranslations;
  const translationsSnapshot = useTranslationsSnapshot();
  const onMissingTranslation = useHandleMissingTranslation();

  // React subscribes again whenever these change, so they change only with
  // the lookup.
  const hasLookup =
    lookup != null && i18nStore !== undefined && translationsSnapshot !== null;
  const locale = lookup?.locale;
  const content = lookup?.content;
  const options = lookup?.options;
  const subscribe = useCallback(
    (listener: () => void) =>
      hasLookup
        ? i18nStore.subscribeToTranslate(
            { locale: locale!, content: content!, options: options! },
            listener
          )
        : noopUnsubscribe,
    [i18nStore, hasLookup, locale, content, options]
  );
  const getSnapshot = useCallback(
    () =>
      hasLookup
        ? i18nStore.getTranslateSnapshot(
            { locale: locale!, content: content!, options: options! },
            translationsSnapshot
          )
        : undefined,
    [i18nStore, hasLookup, locale, content, options, translationsSnapshot]
  );
  const storeTranslation = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getSnapshot
  );

  if (lazy && lookup && translationsSnapshot)
    return (
      lookupTranslation(translationsSnapshot, lookup) ??
      lookupTranslation(lazy.snapshot, lookup)
    );
  if (hasLookup && storeTranslation == null && isDevHotReloadEnabled()) {
    onMissingTranslation(lookup);
  }

  return storeTranslation;
}
