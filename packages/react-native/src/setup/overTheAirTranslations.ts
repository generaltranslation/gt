import type { ReactInitializeGTParams } from '@generaltranslation/react-core/pure';
import { stableStringify } from 'generaltranslation/internal';
import { getRemoteTranslationsUrl } from 'gt-i18n/internal';
import type { Hash } from 'gt-i18n/internal/types';
import type { Translation } from 'gt-i18n/types';
import { GtReactNative } from '../NativeGtReactNative';
import type { LocaleTranslations } from '../provider/loadTranslations';
import {
  noPublishedTranslationsWarning,
  overTheAirTranslationsFailedWarning,
  overTheAirTranslationsUnavailableWarning,
} from '../errors-dir/warnings';

/** Downloaded translations that differ from bundled ones, each with the stable serialization of the bundled translation it replaces ('' when the bundle lacks one). */
type Overrides = Record<Hash, [base: string, translation: Translation]>;
type StoredFile = {
  url: string;
  etag: string | null;
  overrides: Overrides;
};

export function withOverTheAirTranslations(
  config: ReactInitializeGTParams
): ReactInitializeGTParams {
  const { loadTranslations, projectId, cacheUrl, _branchId, customMapping } =
    config;
  const native = GtReactNative;
  if (!native) return config;
  if (
    !loadTranslations ||
    !projectId ||
    cacheUrl === null ||
    !native.readFile
  ) {
    console.warn(overTheAirTranslationsUnavailableWarning);
    return config;
  }

  const load = async (locale: string): Promise<LocaleTranslations> => {
    const bundled = (await loadTranslations(locale)) as LocaleTranslations;
    // Omits _versionId so translations published after newer source uploads still reach this build; keys are source hashes.
    const url = getRemoteTranslationsUrl(
      { cacheUrl, projectId, _branchId, customMapping },
      locale
    );
    const name = `v2-${encodeURIComponent(locale)}.json`;
    const stored = native.readFile(name);
    const file = parseStoredFile(stored, url);
    const { translations, applied, complete } = applyOverrides(
      bundled,
      file?.overrides ?? {}
    );
    // A skipped override means the bundle changed or the entry is malformed, so only a full download can rebuild the file.
    const etag = complete ? (file?.etag ?? null) : null;
    void download(url, etag)
      .then((result) => {
        if (!result) return;
        const contents = JSON.stringify({
          url,
          etag: result.etag,
          overrides: diffOverrides(bundled, result.translations, applied),
        } satisfies StoredFile);
        return contents === stored
          ? undefined
          : native.writeFile(name, contents);
      })
      .catch((error: unknown) => {
        console.warn(overTheAirTranslationsFailedWarning(error));
      });

    return translations;
  };

  const loaded = new Map<string, Promise<LocaleTranslations>>();
  return {
    ...config,
    loadTranslations: (locale) => {
      let translations = loaded.get(locale);
      if (!translations) {
        translations = load(locale);
        loaded.set(locale, translations);
        translations.catch(() => loaded.delete(locale));
      }
      return translations;
    },
  };
}

function parseStoredFile(stored: string | null, url: string) {
  if (!stored) return null;
  try {
    const file = JSON.parse(stored) as StoredFile;
    return file.url === url ? file : null;
  } catch {
    return null;
  }
}

function applyOverrides(bundled: LocaleTranslations, overrides: Overrides) {
  let translations = bundled;
  const applied: Overrides = {};
  let complete = true;
  for (const [hash, override] of Object.entries(overrides)) {
    if (
      !Array.isArray(override) ||
      stableStringify(bundled[hash]) !== override[0]
    ) {
      complete = false;
      continue;
    }
    if (translations === bundled) translations = { ...bundled };
    translations[hash] = override[1];
    applied[hash] = override;
  }
  return { translations, applied, complete };
}

async function download(url: string, etag: string | null) {
  let response: Response;
  try {
    response = await fetch(
      url,
      etag ? { headers: { 'If-None-Match': etag } } : undefined
    );
  } catch {
    // Requests fail routinely offline, and the next launch tries again.
    return null;
  }
  if (response.status === 304) return null;
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${url}`);
  const translations: unknown = await response.json();
  if (
    typeof translations !== 'object' ||
    translations === null ||
    Array.isArray(translations) ||
    Object.keys(translations).length === 0
  ) {
    console.warn(noPublishedTranslationsWarning(url));
    return null;
  }
  return {
    translations: translations as LocaleTranslations,
    etag: response.headers.get('ETag'),
  };
}

function diffOverrides(
  bundled: LocaleTranslations,
  downloaded: LocaleTranslations,
  applied: Overrides
) {
  const overrides: Overrides = {};
  for (const [hash, translation] of Object.entries(downloaded)) {
    const own = bundled[hash];
    if (translation === own) continue;
    const base = stableStringify(own);
    if (stableStringify(translation) !== base) {
      overrides[hash] = [base, translation];
    }
  }
  // Keeping only overrides of bundled translations bounds the file by the bundle and the latest download.
  for (const [hash, override] of Object.entries(applied)) {
    if (downloaded[hash] === undefined && override[0] !== '') {
      overrides[hash] = override;
    }
  }
  return overrides;
}
