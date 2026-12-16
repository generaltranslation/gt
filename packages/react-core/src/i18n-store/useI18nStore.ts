import { useGTContext, type ProviderTranslations } from '../context/context';
import type { I18nStore } from './I18nStore';
import { getI18nStore } from './singleton-operations';
import {
  getGlobalTranslationsSnapshot,
  isGlobalTranslationsSnapshotInitialized,
  type TranslationsSnapshot,
} from '../translations-snapshot/singleton-operations';

// One object, so hooks that depend on the snapshot keep what they memoized.
const NO_TRANSLATIONS: TranslationsSnapshot = Object.freeze({});

export function useI18nStore(): I18nStore | undefined {
  const context = useGTContext();
  if (context?.translationsSnapshot === null) return undefined;
  return context?.i18nStore ?? getI18nStore();
}

export function useTranslationsSnapshot(): ProviderTranslations {
  const context = useGTContext();
  if (context) return context.translationsSnapshot;
  return isGlobalTranslationsSnapshotInitialized()
    ? getGlobalTranslationsSnapshot()
    : NO_TRANSLATIONS;
}
