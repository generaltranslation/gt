import { isMessageTree, type MessageTree } from '@generaltranslation/icu';
import {
  checkTranslation,
  icuToMessage,
} from '@generaltranslation/icu/convert';
import { hashSource } from 'generaltranslation/id';
import type { DataFormat } from '@generaltranslation/format';
import type { Metadata } from '../types/index.js';
import { resolveCanonicalLocale } from '../utils/api.js';

/** The metadata of one GTJSON entry that its hash depends on. */
export type CatalogEntryMetadata = Pick<Metadata, 'context' | 'maxChars'> & {
  dataFormat?: DataFormat;
};

/** The GTJSON the current code produces: its content and metadata by hash. */
export type CurrentCatalog = {
  entries: Record<string, unknown>;
  metadata: Record<string, CatalogEntryMetadata | undefined>;
};

/** The source and translations of the version the project was translated at. */
export type LegacyCatalog = {
  source: Record<string, unknown>;
  /** Translations by locale, then by hash. */
  translations: Record<string, Record<string, unknown> | undefined>;
};

/** A current entry under its legacy hash, or a plain-text message tree that was the ICU string `legacyHash`. */
export type EntryMatch =
  | { kind: 'same-hash' }
  | { kind: 'plain-text'; legacyHash: string };

export type RejectedTranslation = { hash: string; reason: string };

export type LocaleMigration = {
  /** Translations by current hash, ready to upload. */
  translations: Record<string, unknown>;
  /** Matched entries whose legacy translation is missing in this locale. */
  missing: string[];
  /** Legacy translations that cannot be carried, with the reason. */
  rejected: RejectedTranslation[];
  /** Every current entry has a translation, so the locale needs no translation job. */
  complete: boolean;
};

export type CatalogMigration = {
  matches: Record<string, EntryMatch>;
  /** Current entries with no legacy entry; `gt translate` translates them. */
  unmatched: string[];
  locales: Record<string, LocaleMigration>;
};

/** Carries legacy translations to the current hashes of the entries whose hash did not change and of plain-text message trees. */
export function migrateCatalog(
  current: CurrentCatalog,
  legacy: LegacyCatalog,
  locales: string[]
): CatalogMigration {
  // Keyed by hashes and locales from downloaded data, so without a prototype.
  const matches: Record<string, EntryMatch> = Object.create(null);
  const unmatched: string[] = [];
  const entries = Object.entries(current.entries);
  for (const [hash, source] of entries) {
    const metadata = Object.hasOwn(current.metadata, hash)
      ? current.metadata[hash]
      : undefined;
    const match = matchEntry(hash, source, metadata, legacy);
    if (match) matches[hash] = match;
    else unmatched.push(hash);
  }
  const matched = Object.entries(matches);

  const migrated: Record<string, LocaleMigration> = Object.create(null);
  for (const locale of locales) {
    const legacyTranslations = Object.hasOwn(legacy.translations, locale)
      ? legacy.translations[locale]
      : undefined;
    const canonicalLocale = resolveCanonicalLocale(locale);
    const result: LocaleMigration = {
      translations: Object.create(null),
      missing: [],
      rejected: [],
      complete: false,
    };
    let count = 0;
    for (const [hash, match] of matched) {
      const legacyHash = match.kind === 'plain-text' ? match.legacyHash : hash;
      const value =
        isRecord(legacyTranslations) &&
        Object.hasOwn(legacyTranslations, legacyHash)
          ? legacyTranslations[legacyHash]
          : undefined;
      if (value == null) {
        result.missing.push(hash);
        continue;
      }
      const converted = convertTranslation(
        match,
        current.entries[hash],
        Object.hasOwn(current.metadata, hash)
          ? current.metadata[hash]
          : undefined,
        value,
        canonicalLocale
      );
      if ('reason' in converted) {
        result.rejected.push({ hash, reason: converted.reason });
      } else {
        result.translations[hash] = converted.translation;
        count++;
      }
    }
    result.complete = count === entries.length;
    migrated[locale] = result;
  }
  return { matches, unmatched, locales: migrated };
}

function matchEntry(
  hash: string,
  source: unknown,
  metadata: CatalogEntryMetadata | undefined,
  legacy: LegacyCatalog
): EntryMatch | undefined {
  // The hash covers the source and options, minus fields it ignores.
  if (Object.hasOwn(legacy.source, hash)) return { kind: 'same-hash' };
  const legacyHash = getLegacyPlainTextHash(hash, source, metadata);
  if (
    legacyHash !== undefined &&
    Object.hasOwn(legacy.source, legacyHash) &&
    legacy.source[legacyHash] === source
  ) {
    return { kind: 'plain-text', legacyHash };
  }
  return undefined;
}

/** The hash a plain-text message tree had as an ICU string, or undefined when its hash is not that of its own source and options. */
export function getLegacyPlainTextHash(
  hash: string,
  source: unknown,
  metadata: CatalogEntryMetadata | undefined
): string | undefined {
  if (metadata?.dataFormat !== 'MESSAGE_TREE') return undefined;
  if (typeof source !== 'string' || !isPlainIcuText(source)) return undefined;
  // GTJSON metadata records the effective review setting, so the hash tells whether the message set one.
  for (const requiresReview of [false, true]) {
    const options = {
      source,
      ...(metadata.context && { context: metadata.context }),
      ...(metadata.maxChars != null && { maxChars: metadata.maxChars }),
      ...(requiresReview && { requiresReview }),
    };
    if (hashSource({ ...options, dataFormat: 'MESSAGE_TREE' }) === hash) {
      return hashSource({ ...options, dataFormat: 'ICU' });
    }
  }
  return undefined;
}

/** Text that ICU reads as itself: no variable, tag, or escape. */
export function isPlainIcuText(text: string): boolean {
  try {
    const { tree, formats } = icuToMessage(text);
    return tree === text && Object.keys(formats).length === 0;
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function convertTranslation(
  match: EntryMatch,
  source: unknown,
  metadata: CatalogEntryMetadata | undefined,
  value: unknown,
  locale: string
): { translation: unknown } | { reason: string } {
  const isTree =
    match.kind === 'plain-text' || metadata?.dataFormat === 'MESSAGE_TREE';
  // The platform rejects an empty translation of a message tree that is not empty, and with it the whole locale.
  if (isTree && value === '' && source !== '') {
    return { reason: 'the legacy translation is empty' };
  }
  if (match.kind === 'plain-text') {
    if (typeof value !== 'string') {
      return { reason: 'the legacy translation is not an ICU string' };
    }
    // Text without ICU syntax reads as itself, and plain text fits a plain-text source.
    if (!/[{}'<]/.test(value)) return { translation: value };
    try {
      const message = icuToMessage(value);
      if (
        Object.keys(message.formats).length > 0 ||
        typeof message.tree !== 'string'
      ) {
        return {
          reason: 'the legacy translation has ICU syntax its source does not',
        };
      }
      return { translation: message.tree };
    } catch {
      return { reason: 'the legacy translation is not a valid ICU string' };
    }
  }
  if (isTree) {
    return checkTree(source as MessageTree, value, locale);
  }
  if (typeof source === 'string' && typeof value !== 'string') {
    return { reason: 'the legacy translation of a string is not a string' };
  }
  return { translation: value };
}

/** Checks a translation of a message tree as the platform does on upload. */
function checkTree(
  source: MessageTree,
  translation: unknown,
  locale: string
): { translation: unknown } | { reason: string } {
  if (!isMessageTree(translation)) {
    return { reason: 'the translation is not a message tree' };
  }
  let problem: string | undefined;
  try {
    problem = checkTranslation(
      source,
      { tree: translation, formats: {} },
      { locale }
    );
  } catch (error) {
    problem = error instanceof Error ? error.message : String(error);
  }
  return problem === undefined
    ? { translation }
    : { reason: `the translation does not fit its source: ${problem}` };
}
