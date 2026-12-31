import {
  isMessageTree,
  type MessageBranches,
  type MessageNode,
  type MessageTree,
} from '@generaltranslation/icu';
import {
  checkTranslation,
  icuToMessage,
  messageTreeToIcu,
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
 * each of `legacyKeys` in order of preference, a message tree with variables
 * that was an ICU string under each of `legacyHashes`, or a `<T>` that was
 * `legacyHash` before its unnamed variables lost their legacy names.
 */
type EntryMatch =
  | { kind: 'same-hash' }
  | { kind: 'plain-text'; legacyKeys: LegacyKey[] }
  | { kind: 'icu-string'; legacyHashes: string[] }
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
 * Carries legacy translations to the current hashes of the entries whose hash did not change, of message trees that were ICU or STRING messages, and of `<T>` entries whose unnamed variables lost their legacy names.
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
        carry === 'ICU string'
          ? readsAs(value, source)
          : isDeepStrictEqual(
              value,
              carry === 'JSX' ? toLegacyJsx(source as JsxChildren) : source
            );
      // `gt generate` writes the source text for a message it has no translation of, so a key a local file added with that text is a placeholder: no translation, and no edit to reapply.
      const isPlaceholder = (candidate: (typeof available)[number]) =>
        editedHashes?.get(candidate.legacyHash) === 'added' &&
        isSourceText(candidate);
      for (const candidate of available) {
        if (isPlaceholder(candidate)) used.add(candidate.legacyHash);
      }
      const translated = available.filter(
        (candidate) => !isPlaceholder(candidate)
      );
      const edit = translated.find((candidate) =>
        editedHashes?.has(candidate.legacyHash)
      );
      // An edit is carried or reported; otherwise each key is tried in turn, real translations first.
      const tries = edit
        ? [edit]
        : [
            ...translated.filter((candidate) => !isSourceText(candidate)),
            ...translated.filter(isSourceText),
          ];
      if (tries.length === 0) {
        result.missing.push(hash);
        continue;
      }
      if (edit) used.add(edit.legacyHash);
      const metadata = Object.hasOwn(current.metadata, hash)
        ? current.metadata[hash]
        : undefined;
      let rejection: string | undefined;
      for (const candidate of tries) {
        const carried = carryTranslation(
          candidate,
          match,
          source,
          metadata,
          locale,
          editedHashes?.has(candidate.legacyHash) ?? false,
          keepEmpty
        );
        if ('translation' in carried) {
          result.translations[hash] = carried.translation;
          rejection = undefined;
          break;
        }
        rejection ??= carried.reason;
      }
      if (rejection !== undefined) {
        result.rejected.push({ hash, reason: rejection });
      }
    }
    result.uncarriedEdits = [...(editedHashes?.keys() ?? [])].filter(
      (legacyHash) => !used.has(legacyHash)
    );
    migrated[locale] = result;
  }
  return { matches, unmatched, locales: migrated };
}

/** The translation of the current entry that a legacy translation becomes, or why the platform would reject it. */
function carryTranslation(
  { carry, value }: { carry: Carry; value: unknown },
  match: EntryMatch,
  source: unknown,
  metadata: CatalogEntryMetadata | undefined,
  locale: string,
  edited: boolean,
  keepEmpty: boolean
): { translation: unknown } | { reason: string } {
  // Every ICU string carried is checked as the platform checks it, edited or not.
  const problem =
    edited && carry !== 'ICU string'
      ? checkEdit(match, source, metadata, value, locale)
      : undefined;
  if (problem !== undefined) return { reason: problem };
  if (carry === 'as-is') return { translation: value };
  if (carry === 'JSX') {
    const translation = carryLegacyJsxTranslation(
      value,
      toLegacyJsx(source as JsxChildren),
      resolveCanonicalLocale(locale)
    );
    return translation === undefined
      ? {
          reason:
            'the legacy translation has a variable or a branch that does not fit its source',
        }
      : { translation };
  }
  // A local file can hold any JSON under a key the platform kept a string under.
  if (typeof value !== 'string') {
    return { reason: 'the legacy translation of a string is not a string' };
  }
  return carry === 'ICU string'
    ? convertIcuString(value, source as MessageTree, locale)
    : convertPlainText(value, source, carry, keepEmpty);
}

/** How a translation under a key becomes one of the current entry: as it is, from a legacy plain-text ICU or STRING message, from a legacy ICU string with variables, or from a legacy `<T>`. */
type Carry = 'as-is' | LegacyFormat | 'ICU string' | 'JSX';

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
  if (match.kind === 'icu-string') {
    return [
      current,
      ...match.legacyHashes.map((legacyHash) => ({
        legacyHash,
        carry: 'ICU string' as const,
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
  const legacyHashes = getLegacyIcuHashes(hash, source, metadata).filter(
    (legacyHash) => isTranslated(legacy, legacyHash)
  );
  if (legacyHashes.length > 0) return { kind: 'icu-string', legacyHashes };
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
  const options = getHashOptions(hash, source, metadata);
  return (
    options && hashSource({ source, ...options, dataFormat: legacyFormat })
  );
}

/** The hashes a message tree with variables had as an ICU string, one for each way its legacy code could spell it. */
function getLegacyIcuHashes(
  hash: string,
  source: unknown,
  metadata: CatalogEntryMetadata | undefined
): string[] {
  if (metadata?.dataFormat !== 'MESSAGE_TREE') return [];
  if (typeof source === 'string' || !isMessageTree(source)) return [];
  const options = getHashOptions(hash, source, metadata);
  if (!options) return [];
  const spellings = new Set<string>();
  // The tree sorts branch keys, which the legacy string kept in written order.
  for (const tree of [source, inWrittenOrder(source)]) {
    let icu: string;
    try {
      icu = messageTreeToIcu(tree);
    } catch {
      return [];
    }
    for (const spelling of [icu, spaceArguments(icu)]) {
      // The printer doubles every apostrophe, and ICU reads one that quotes nothing, as in `{name}'s`, as itself.
      for (const variant of [spelling, spelling.replaceAll("''", "'")]) {
        if (!spellings.has(variant) && readsAs(variant, source)) {
          spellings.add(variant);
        }
      }
    }
  }
  return [...spellings].map((spelling) =>
    hashSource({ source: spelling, ...options, dataFormat: 'ICU' })
  );
}

const pluralCategories = ['zero', 'one', 'two', 'few', 'many'];

/** Where people write a branch key: exact values, plural categories, other select keys, then `other`. */
function writtenRank(key: string): [number, number] {
  if (key.startsWith('=')) return [0, Number(key.slice(1))];
  const category = pluralCategories.indexOf(key);
  if (category >= 0) return [1, category];
  return [key === 'other' ? 3 : 2, 0];
}

/** The tree with its branch keys in the order people write them. */
function inWrittenOrder(tree: MessageTree): MessageTree {
  if (typeof tree === 'string') return tree;
  return tree.map((node): MessageNode => {
    if (typeof node !== 'object') return node;
    if (node[1] === 'tag') return [node[0], 'tag', inWrittenOrder(node[2])];
    if (
      node[1] !== 'select' &&
      node[1] !== 'plural' &&
      node[1] !== 'selectordinal'
    ) {
      return node;
    }
    const keys = Object.keys(node[2]).sort((a, b) => {
      const [rankA, valueA] = writtenRank(a);
      const [rankB, valueB] = writtenRank(b);
      return rankA - rankB || valueA - valueB || (a < b ? -1 : a > b ? 1 : 0);
    });
    // Null prototype so a `__proto__` key stays an own branch.
    const branches: MessageBranches = Object.create(null);
    // `keys` are this object's own.
    for (const key of keys) branches[key] = inWrittenOrder(node[2][key]!);
    return node[1] === 'select'
      ? [node[0], 'select', branches]
      : node[3] === undefined
        ? [node[0], node[1], branches]
        : [node[0], node[1], branches, node[3]];
  });
}

/** The conventional spelling, `{count, plural, one {# file} other {# files}}`, of what the printer writes as `{count,plural,one{# file} other{# files}}`. */
function spaceArguments(icu: string): string {
  return icu
    .replace(
      /\{([^\s{}',]+),(plural|selectordinal|select|number|date|time)(,?)/g,
      (_match, name, type, comma) => `{${name}, ${type}${comma && ', '}`
    )
    .replace(/(\s)(=\d+|\w+)\{/g, '$1$2 {');
}

/** The options a message tree was hashed with, or undefined when its hash is not that of its own source and options. */
function getHashOptions(
  hash: string,
  source: MessageTree,
  metadata: CatalogEntryMetadata
) {
  // GTJSON metadata records the effective review setting, so the hash tells whether the message set one.
  for (const requiresReview of [false, true]) {
    const options = {
      ...(metadata.context && { context: metadata.context }),
      ...(metadata.maxChars != null && { maxChars: metadata.maxChars }),
      ...(requiresReview && { requiresReview }),
    };
    if (
      hashSource({ source, ...options, dataFormat: 'MESSAGE_TREE' }) === hash
    ) {
      return options;
    }
  }
  return undefined;
}

/** Whether a value is an ICU string that reads as the message tree. */
function readsAs(value: unknown, tree: unknown): boolean {
  if (typeof value !== 'string') return false;
  try {
    return isDeepStrictEqual(icuToMessage(value).tree, tree);
  } catch {
    return false;
  }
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

/** The message tree of an ICU string translation of a message tree with variables, or why the platform would reject it. */
function convertIcuString(
  value: string,
  source: MessageTree,
  locale: string
): { translation: MessageTree } | { reason: string } {
  let problem: string | undefined;
  try {
    const message = icuToMessage(value);
    problem = checkTranslation(source, message, {
      locale: resolveCanonicalLocale(locale),
    });
    if (problem === undefined) return { translation: message.tree };
  } catch (error) {
    if (error instanceof SyntaxError) {
      return { reason: 'the legacy translation is not a valid ICU string' };
    }
    problem = error instanceof Error ? error.message : String(error);
  }
  return {
    reason: `the legacy translation does not fit its source: ${problem}`,
  };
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
