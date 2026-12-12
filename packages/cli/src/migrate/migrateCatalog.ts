import { isMessageTree, type MessageTree } from '@generaltranslation/icu';
import {
  checkTranslation,
  icuToMessage,
} from '@generaltranslation/icu/convert';
import { isDeepStrictEqual } from 'node:util';
import { hashSource } from 'generaltranslation/id';
import type { DataFormat, JsxChildren } from '@generaltranslation/format';
import type { Metadata } from '../types/index.js';
import { resolveCanonicalLocale } from '../utils/api.js';
import { carryLegacyJsxTranslation, toLegacyJsx } from './legacyJsx.js';

/** The metadata of one GTJSON entry that its hash depends on. */
export type CatalogEntryMetadata = Pick<Metadata, 'context' | 'maxChars'> & {
  dataFormat?: DataFormat;
};

/** The GTJSON the current code produces: its content and metadata by hash. */
export type CurrentCatalog = {
  entries: Record<string, unknown>;
  metadata: Record<string, CatalogEntryMetadata | undefined>;
};

/** The translations of the version the project was translated at, by locale, then by hash. */
export type LegacyTranslations = Record<
  string,
  Record<string, unknown> | undefined
>;

/** The formats a plain-text message had before it was a message tree. */
const legacyFormats = ['ICU', 'STRING'] as const;
type LegacyFormat = (typeof legacyFormats)[number];

type LegacyKey = { legacyHash: string; legacyFormat: LegacyFormat };

/**
 * A current entry under its legacy hash, a plain-text message tree that was
 * each of `legacyKeys` in order of preference, or a `<T>` that was
 * `legacyHash` before its unnamed variables lost their legacy names.
 */
type EntryMatch =
  | { kind: 'same-hash' }
  | { kind: 'plain-text'; legacyKeys: LegacyKey[] }
  | { kind: 'jsx'; legacyHash: string };

/** How a local file edited a legacy translation: changed the downloaded value, or added a key the download lacks. */
export type LocalEdit = 'changed' | 'added';

type RejectedTranslation = { hash: string; reason: string };

type LocaleMigration = {
  /** Translations by current hash, ready to upload. */
  translations: Record<string, unknown>;
  /** Matched entries whose legacy translation is missing in this locale. */
  missing: string[];
  /** Legacy translations that cannot be carried, with the reason. */
  rejected: RejectedTranslation[];
  /** Legacy hashes edited in a local file whose translation is neither carried nor rejected. */
  uncarriedEdits: string[];
};

export type CatalogMigration = {
  matches: Record<string, EntryMatch>;
  /** Current entries with no legacy entry; `gt translate` translates them. */
  unmatched: string[];
  locales: Record<string, LocaleMigration>;
};

/**
 * Carries legacy translations to the current hashes of the entries whose hash did not change, of plain-text message trees, and of `<T>` entries whose unnamed variables lost their legacy names.
 * Each legacy hash is computed from the current source, so a translation under it was made for that source.
 *
 * @param edited - By locale, the legacy hashes whose translation comes from a local file rather than the platform, checked as the platform checks an upload, each as a value the file changed or a key it added.
 * @param keepEmpty - Carries an empty translation, which local files render but the platform rejects on upload.
 */
export function migrateCatalog(
  current: CurrentCatalog,
  legacy: LegacyTranslations,
  locales: string[],
  edited: ReadonlyMap<string, ReadonlyMap<string, LocalEdit>>,
  keepEmpty: boolean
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
    const legacyTranslations = Object.hasOwn(legacy, locale)
      ? legacy[locale]
      : undefined;
    const editedHashes = edited.get(locale);
    const result: LocaleMigration = {
      translations: Object.create(null),
      missing: [],
      rejected: [],
      uncarriedEdits: [],
    };
    const used = new Set<string>();
    const translationOf = (legacyHash: string) =>
      legacyTranslations && Object.hasOwn(legacyTranslations, legacyHash)
        ? legacyTranslations[legacyHash]
        : undefined;
    for (const [hash, match] of matched) {
      const source = current.entries[hash];
      const available = candidatesOf(hash, match).flatMap((candidate) => {
        const value = translationOf(candidate.legacyHash);
        return value == null ? [] : [{ ...candidate, value }];
      });
      const isSourceText = ({ carry, value }: (typeof available)[number]) =>
        isDeepStrictEqual(
          value,
          carry === 'JSX' ? toLegacyJsx(source as JsxChildren) : source
        );
      // `gt generate` writes the source text for a message it has no translation of, so a key a local file added with that text is no translation and no edit to reapply.
      const translated = available.filter((candidate) => {
        if (
          editedHashes?.get(candidate.legacyHash) !== 'added' ||
          !isSourceText(candidate)
        ) {
          return true;
        }
        used.add(candidate.legacyHash);
        return false;
      });
      const chosen =
        translated.find((candidate) =>
          editedHashes?.has(candidate.legacyHash)
        ) ??
        translated.find((candidate) => !isSourceText(candidate)) ??
        translated[0];
      if (!chosen) {
        result.missing.push(hash);
        continue;
      }
      const { legacyHash, carry, value } = chosen;
      used.add(legacyHash);
      const problem = editedHashes?.has(legacyHash)
        ? checkEdit(
            match,
            source,
            Object.hasOwn(current.metadata, hash)
              ? current.metadata[hash]
              : undefined,
            value,
            locale
          )
        : undefined;
      if (problem !== undefined) {
        result.rejected.push({ hash, reason: problem });
        continue;
      }
      if (carry === 'as-is') {
        result.translations[hash] = value;
        continue;
      }
      if (carry === 'JSX') {
        const translation = carryLegacyJsxTranslation(
          value,
          toLegacyJsx(source as JsxChildren),
          resolveCanonicalLocale(locale)
        );
        if (translation === undefined) {
          result.rejected.push({
            hash,
            reason:
              'the legacy translation has a variable or a branch that does not fit its source',
          });
        } else {
          result.translations[hash] = translation;
        }
        continue;
      }
      // A local file can hold any JSON under a key the platform kept a string under.
      if (typeof value !== 'string') {
        result.rejected.push({
          hash,
          reason: 'the legacy translation of a string is not a string',
        });
        continue;
      }
      const converted = convertPlainText(value, source, carry, keepEmpty);
      if ('reason' in converted) {
        result.rejected.push({ hash, reason: converted.reason });
      } else {
        result.translations[hash] = converted.translation;
      }
    }
    result.uncarriedEdits = [...(editedHashes?.keys() ?? [])].filter(
      (legacyHash) => !used.has(legacyHash)
    );
    migrated[locale] = result;
  }
  return { matches, unmatched, locales: migrated };
}

/** How a translation under a key becomes one of the current entry: as it is, from a legacy ICU or STRING message, or from a legacy `<T>`. */
type Carry = 'as-is' | LegacyFormat | 'JSX';

/** The keys a translation of an entry can be under in one locale, the current hash first. */
function candidatesOf(
  hash: string,
  match: EntryMatch
): { legacyHash: string; carry: Carry }[] {
  const current = { legacyHash: hash, carry: 'as-is' as const };
  if (match.kind === 'plain-text') {
    return [
      current,
      ...match.legacyKeys.map(({ legacyHash, legacyFormat }) => ({
        legacyHash,
        carry: legacyFormat,
      })),
    ];
  }
  if (match.kind === 'jsx') {
    return [current, { legacyHash: match.legacyHash, carry: 'JSX' }];
  }
  return [current];
}

function matchEntry(
  hash: string,
  source: unknown,
  metadata: CatalogEntryMetadata | undefined,
  legacy: LegacyTranslations
): EntryMatch | undefined {
  const legacyJsxHash = getLegacyJsxHash(hash, source, metadata);
  if (legacyJsxHash !== undefined && isTranslated(legacy, legacyJsxHash)) {
    return { kind: 'jsx', legacyHash: legacyJsxHash };
  }
  const legacyKeys: LegacyKey[] = [];
  for (const legacyFormat of legacyFormats) {
    const legacyHash = getLegacyPlainTextHash(
      hash,
      source,
      metadata,
      legacyFormat
    );
    if (legacyHash !== undefined && isTranslated(legacy, legacyHash)) {
      legacyKeys.push({ legacyHash, legacyFormat });
    }
  }
  if (legacyKeys.length > 0) return { kind: 'plain-text', legacyKeys };
  // A translation file rewritten for the current messages can hold their hashes, with only source text, beside the legacy ones.
  return isTranslated(legacy, hash) ? { kind: 'same-hash' } : undefined;
}

function isTranslated(legacy: LegacyTranslations, legacyHash: string) {
  return Object.values(legacy).some(
    (translations) =>
      translations !== undefined && Object.hasOwn(translations, legacyHash)
  );
}

/** The hash a plain-text message tree had as an ICU or STRING message, or undefined when its hash is not that of its own source and options. */
export function getLegacyPlainTextHash(
  hash: string,
  source: unknown,
  metadata: CatalogEntryMetadata | undefined,
  legacyFormat: LegacyFormat
): string | undefined {
  if (metadata?.dataFormat !== 'MESSAGE_TREE') return undefined;
  if (typeof source !== 'string') return undefined;
  // A STRING message reads as its own text, as a plain-text tree does; an ICU one only without ICU syntax.
  if (legacyFormat === 'ICU' && !isPlainIcuText(source)) return undefined;
  // GTJSON metadata records the effective review setting, so the hash tells whether the message set one.
  for (const requiresReview of [false, true]) {
    const options = {
      source,
      ...(metadata.context && { context: metadata.context }),
      ...(metadata.maxChars != null && { maxChars: metadata.maxChars }),
      ...(requiresReview && { requiresReview }),
    };
    if (hashSource({ ...options, dataFormat: 'MESSAGE_TREE' }) === hash) {
      return hashSource({ ...options, dataFormat: legacyFormat });
    }
  }
  return undefined;
}

/** The hash a `<T>` had when its unnamed variables carried legacy names, or undefined when that does not change it. */
function getLegacyJsxHash(
  hash: string,
  source: unknown,
  metadata: CatalogEntryMetadata | undefined
): string | undefined {
  if (metadata?.dataFormat !== 'JSX') return undefined;
  const legacySource = toLegacyJsx(source as JsxChildren);
  if (legacySource === undefined || isDeepStrictEqual(legacySource, source)) {
    return undefined;
  }
  for (const requiresReview of [false, true]) {
    const options = {
      ...(metadata.context && { context: metadata.context }),
      ...(metadata.maxChars != null && { maxChars: metadata.maxChars }),
      ...(requiresReview && { requiresReview }),
      dataFormat: 'JSX' as const,
    };
    if (hashSource({ source: source as JsxChildren, ...options }) === hash) {
      return hashSource({ source: legacySource, ...options });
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

/** The text of an ICU or STRING translation of a plain-text message, which the platform checks as a message tree on upload. */
function convertPlainText(
  value: string,
  source: unknown,
  legacyFormat: LegacyFormat,
  keepEmpty: boolean
): { translation: string } | { reason: string } {
  // The platform rejects an empty translation of a message tree that is not empty, and with it the whole locale.
  if (!keepEmpty && value === '' && source !== '') {
    return { reason: 'the legacy translation is empty' };
  }
  // A STRING translation, and ICU text without ICU syntax, read as themselves.
  if (legacyFormat === 'STRING' || !/[{}'<]/.test(value)) {
    return { translation: value };
  }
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

/** Why a translation from a local file would make the platform reject its locale, or undefined when it fits its source. */
function checkEdit(
  match: EntryMatch,
  source: unknown,
  metadata: CatalogEntryMetadata | undefined,
  value: unknown,
  locale: string
): string | undefined {
  if (match.kind === 'plain-text' || typeof source === 'string') {
    if (typeof value !== 'string') {
      return 'the local translation of a string is not a string';
    }
  }
  if (metadata?.dataFormat !== 'MESSAGE_TREE') return undefined;
  if (value === '' && source !== '') return 'the local translation is empty';
  if (!isMessageTree(value)) {
    return 'the local translation is not a message tree';
  }
  let problem: string | undefined;
  try {
    problem = checkTranslation(
      source as MessageTree,
      { tree: value, formats: {} },
      { locale: resolveCanonicalLocale(locale) }
    );
  } catch (error) {
    problem = error instanceof Error ? error.message : String(error);
  }
  return problem === undefined
    ? undefined
    : `the local translation does not fit its source: ${problem}`;
}
