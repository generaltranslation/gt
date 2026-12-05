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
import { getI18nConfig } from 'gt-i18n/internal';
import { useHandleMissingTranslation } from './utils/missing-translation';

type UseTranslate = <T extends Content>(
  lookup: TranslateLookup<T> | undefined
) => TranslateSnapshot<T>;

const noopUnsubscribe = () => {};

function useTranslateProd<T extends Content>(
  lookup: TranslateLookup<T> | undefined
): TranslateSnapshot<T> {
  const i18nStore = useI18nStore();
  const translationsSnapshot = useTranslationsSnapshot();
  if (!lookup) return undefined;
  return i18nStore.getTranslateSnapshot(lookup, translationsSnapshot);
}

function useTranslateDev<T extends Content>(
  lookup: TranslateLookup<T> | undefined
): TranslateSnapshot<T> {
  const i18nStore = useI18nStore();
  const translationsSnapshot = useTranslationsSnapshot();
  const onMissingTranslation = useHandleMissingTranslation();

  // React subscribes again whenever these change, so they change only with
  // the lookup.
  const hasLookup = lookup != null;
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

  if (
    lookup != null &&
    storeTranslation == null &&
    getI18nConfig().isDevHotReloadEnabled()
  ) {
    onMissingTranslation(lookup);
  }

  return storeTranslation;
}

/**
 * @internal
 */
export const useTranslate: UseTranslate =
  process.env.NODE_ENV === 'production' ? useTranslateProd : useTranslateDev;
