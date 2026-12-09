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
  const matches: Record<string, EntryMatch> = {};
  const unmatched: string[] = [];
  for (const [hash, source] of Object.entries(current.entries)) {
    const match = matchEntry(hash, source, current.metadata[hash], legacy);
    if (match) matches[hash] = match;
    else unmatched.push(hash);
  }

  const migrated: Record<string, LocaleMigration> = {};
  for (const locale of locales) {
    const legacyTranslations = legacy.translations[locale] ?? {};
    const result: LocaleMigration = {
      translations: {},
      missing: [],
      rejected: [],
      complete: false,
    };
    for (const [hash, match] of Object.entries(matches)) {
      const legacyHash = match.kind === 'plain-text' ? match.legacyHash : hash;
      if (!Object.hasOwn(legacyTranslations, legacyHash)) {
        result.missing.push(hash);
        continue;
      }
      const converted = convertTranslation(
        match,
        current.entries[hash],
        current.metadata[hash],
        legacyTranslations[legacyHash],
        locale
      );
      if ('reason' in converted) {
        result.rejected.push({ hash, reason: converted.reason });
      } else {
        result.translations[hash] = converted.translation;
      }
    }
    result.complete =
      Object.keys(result.translations).length ===
      Object.keys(current.entries).length;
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
  if (legacyHash !== undefined && legacy.source[legacyHash] === source) {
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

function convertTranslation(
  match: EntryMatch,
  source: unknown,
  metadata: CatalogEntryMetadata | undefined,
  value: unknown,
  locale: string
): { translation: unknown } | { reason: string } {
  if (match.kind === 'plain-text') {
    if (typeof value !== 'string') {
      return { reason: 'the legacy translation is not an ICU string' };
    }
    let tree: MessageTree;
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
      tree = message.tree;
    } catch {
      return { reason: 'the legacy translation is not a valid ICU string' };
    }
    return checkTree(source as MessageTree, tree, locale);
  }
  if (metadata?.dataFormat === 'MESSAGE_TREE') {
    return checkTree(source as MessageTree, value, locale);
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
      { locale: resolveCanonicalLocale(locale) }
    );
  } catch (error) {
    problem = error instanceof Error ? error.message : String(error);
  }
  return problem === undefined
    ? { translation }
    : { reason: `the translation does not fit its source: ${problem}` };
}
