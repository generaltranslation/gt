import {
  copyJson,
  dedupePending,
  getI18nConfig,
  tellOfLoadedLocale,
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
    const before = snapshot[locale];
    const loaded = await loadTranslationsSnapshot(loader.config, locale);
    if (
      !isTranslationsSnapshotLoaderInitialized() ||
      loader !== getTranslationsSnapshotLoader()
    )
      return;

    // A load replaces prior entries, but not newer ones that arrived while it ran.
    const current = snapshot[locale];
    if (current) {
      for (const [hash, translation] of Object.entries(current)) {
        if (!(hash in loaded) || before?.[hash] !== translation) {
          loaded[hash] = translation;
        }
      }
    }
    snapshot[locale] = loaded;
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
