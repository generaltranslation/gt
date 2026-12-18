import {
  copyJson,
  dedupePending,
  getI18nConfig,
  tellOfLoadedLocale,
  type Hash,
  type LocaleKey,
} from 'gt-i18n/internal';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import { loadTranslationsSnapshot } from './loadTranslationsSnapshot';
import {
  getGlobalTranslationsSnapshot,
  getTranslationsSnapshotLoader,
  isTranslationsSnapshotLoaderInitialized,
  type TranslationsSnapshot,
} from './singleton-operations';

/** A self-loading provider needs a complete locale, not a provider's partial snapshot. */
export function getLoadedSnapshotTranslations(
  locale: LocaleKey
): TranslationsSnapshot[LocaleKey] | undefined {
  if (locale === getI18nConfig().getDefaultLocale()) return {};
  if (!getTranslationsSnapshotLoader().loaded.has(locale)) return undefined;
  return copyJson(getGlobalTranslationsSnapshot()[locale]);
}

/** Rejects on failure so a locale change cannot commit a locale that failed to load. */
export async function ensureGlobalTranslationsSnapshot(
  locale: LocaleKey
): Promise<void> {
  const loader = getTranslationsSnapshotLoader();
  if (loader.loaded.has(locale)) return;
  await dedupePending(loader.pending, locale, async () => {
    const snapshot = getGlobalTranslationsSnapshot();
    // A repeated value is still a newer publication than the load in flight.
    const published = new Set<Hash>();
    loader.published.set(locale, published);
    let loaded: TranslationsSnapshot[LocaleKey];
    try {
      loaded = await loadTranslationsSnapshot(loader.config, locale);
    } finally {
      loader.published.delete(locale);
    }
    if (
      !isTranslationsSnapshotLoaderInitialized() ||
      loader !== getTranslationsSnapshotLoader()
    )
      return;

    for (const hash of published) delete loaded[hash];
    const previous = snapshot[locale];
    snapshot[locale] = previous
      ? Object.assign(Object.create(null), previous, loaded)
      : loaded;
    loader.loaded.add(locale);
    tellOfLoadedLocale(locale);
  });
}

/** Reads accept an existing provider snapshot and retry failed loads on the next call. */
export async function loadGlobalTranslationsSnapshot(
  locale: LocaleKey
): Promise<void> {
  const { pending } = getTranslationsSnapshotLoader();
  if (!pending.has(locale) && getGlobalTranslationsSnapshot()[locale]) return;
  try {
    await ensureGlobalTranslationsSnapshot(locale);
  } catch (error) {
    console.error(createLoadError(locale, error));
  }
}

const createLoadError = (locale: LocaleKey, error: unknown) =>
  createDiagnosticMessage({
    source: '@generaltranslation/react-core',
    severity: 'Error',
    whatHappened: `Could not load translations for locale "${locale}", so content for this locale renders untranslated`,
    why: 'the translation loader failed, usually because translations for this locale have not been generated yet',
    fix: 'Generate translations for this locale, or check your loadTranslations configuration.',
    details: formatDiagnosticErrorDetails(error),
  });
