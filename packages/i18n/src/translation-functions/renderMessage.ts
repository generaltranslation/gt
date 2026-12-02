import {
  isMessageTree,
  type MessageTree,
  type MessageFormats,
} from '@generaltranslation/icu';
import {
  hashSource,
  type MessageTreeHashMetadata,
} from 'generaltranslation/id';
import { formatDiagnosticErrorDetails } from 'generaltranslation/diagnostics';
import { getI18nConfig } from '../i18n-config/singleton-operations';
import { createGtI18nDiagnostic } from '../logs/diagnostics';
import logger from '../logs/logger';
import { createBoundedHashCache } from '../utils/boundedHashCache';
import type { LookupOptions } from './types/options';

export type MessageTreeMetadata = MessageTreeHashMetadata & {
  /** Precomputed hash (e.g. injected by a compiler); skips hashing. */
  $_hash?: string;
};

/**
 * The lookup options of a message tree, as I18nCache lookups take them, with
 * its locale and hash.
 */
export type MessageTreeLookupOptions = Extract<
  LookupOptions,
  { $format: 'MESSAGE_TREE' }
> & { $locale: string; $_hash: string };

/**
 * Reads a tree's catalog entry like I18nCache.lookupTranslation, with the
 * locale in `options.$locale`; the result is validated in development.
 */
export type LookupTreeTranslation = (
  tree: MessageTree,
  options: MessageTreeLookupOptions
) => unknown;

// Plain text is a string wherever it is written, so it has no call site to
// keep its hash, as a template has, and m() would hash it on every render.
const hashText = /* @__PURE__ */ createBoundedHashCache(
  (text) => hashSource({ source: text, dataFormat: 'MESSAGE_TREE' }),
  256
);

/** A tree's catalog key: the precomputed `$_hash`, or the hash of the tree. */
export function hashMessageTree(
  tree: MessageTree,
  { context, maxChars, requiresReview, $_hash }: MessageTreeMetadata
): string {
  if ($_hash != null) return $_hash;
  if (
    typeof tree === 'string' &&
    context === undefined &&
    maxChars == null &&
    requiresReview !== true
  ) {
    return hashText(tree);
  }
  return hashSource({
    source: tree,
    dataFormat: 'MESSAGE_TREE',
    context,
    maxChars,
    requiresReview,
  });
}

/**
 * Renders a source tree in `locale`, using a loaded translated tree when one
 * exists, and the source otherwise. Without `lookupTranslation` it renders the
 * source, and does not hash the tree.
 */
export function renderMessage(
  tree: MessageTree,
  values: Record<string, unknown>,
  formats: MessageFormats,
  locale: string,
  metadata: MessageTreeMetadata,
  lookupTranslation: LookupTreeTranslation | undefined
): string {
  // Without a lookup the caller renders the source, in the locale it gives.
  const sourceLocale = lookupTranslation
    ? getI18nConfig().getDefaultLocale()
    : locale;
  // Read only where a translation fails to format.
  let hash = '';
  let translation: MessageTree | undefined;
  if (lookupTranslation) {
    const options = createMessageTreeLookupOptions(tree, locale, metadata);
    hash = options.$_hash;
    translation = lookupTreeTranslation(
      lookupTranslation(tree, options),
      locale,
      hash
    );
  }

  return formatTranslationOrSource(
    tree,
    translation,
    values,
    formats,
    locale,
    sourceLocale,
    hash,
    metadata.maxChars
  );
}

/**
 * A spliced slot carrying the source message because the target locale had no
 * valid translation; formatted in the configured default locale.
 */
type SplicedFallbackTree = { $f: MessageTree };

/**
 * A call site whose message a compiler built ahead of time: its hash, source
 * tree and literal options, written at the call and passed to the GT with the
 * values in place of the template.
 */
export type PrecomputedMessage = MessageTreeHashMetadata & {
  $_hash?: string;
  $_tree: MessageTree | SplicedFallbackTree;
  /** The formatting context of the tree's variables, when it is static. */
  $_formats?: MessageFormats;
  /** True when the compiler spliced the target locale's tree directly into the chunk. */
  $_spliced?: true;
};

function isSplicedFallbackTree(
  value: MessageTree | SplicedFallbackTree
): value is SplicedFallbackTree {
  return (
    !Array.isArray(value) &&
    typeof value === 'object' &&
    value !== null &&
    '$f' in value
  );
}

const NO_VALUES: Record<string, unknown> = {};
const NO_FORMATS: MessageFormats = {};

export function isPrecomputedMessage(
  value: object
): value is PrecomputedMessage {
  return (value as PrecomputedMessage).$_tree !== undefined;
}

/**
 * Renders a precomputed message like renderMessage renders its template:
 * the same lookup, validation, formatting, fallback and cutoff, and the
 * source without `lookupTranslation`. A spliced message is already in
 * `locale`, so it is formatted there without a lookup.
 */
export function renderPrecomputedMessage(
  site: PrecomputedMessage,
  values: Record<string, unknown> = NO_VALUES,
  formats: MessageFormats = site.$_formats ?? NO_FORMATS,
  locale: string,
  lookupTranslation: LookupTreeTranslation | undefined
): string {
  const rawTree = site.$_tree;
  if (site.$_spliced) {
    const fallback = isSplicedFallbackTree(rawTree);
    const resolvedTree = fallback ? rawTree.$f : rawTree;
    const formatLocale = fallback ? getI18nConfig().getDefaultLocale() : locale;
    let output: string;
    try {
      output = formatTree(resolvedTree, formatLocale, values, formats);
    } catch (error) {
      warnOnce(
        `format:${formatLocale}:spliced`,
        createTranslationFormatWarning(
          formatLocale,
          site.$_hash ?? 'spliced',
          error
        )
      );
      return '';
    }
    return site.maxChars == null
      ? output
      : getI18nConfig().formatCutoff(output, {
          locale: formatLocale,
          maxChars: site.maxChars,
        });
  }
  const tree = isSplicedFallbackTree(rawTree) ? rawTree.$f : rawTree;
  const hash = site.$_hash ?? '';
  let translation: MessageTree | undefined;
  if (lookupTranslation) {
    const entry = lookupTranslation(
      tree,
      createMessageTreeLookupOptions(tree, locale, site)
    );
    // The compiler built the site's own tree, the default locale's entry.
    translation =
      entry === tree ? tree : lookupTreeTranslation(entry, locale, hash);
  }

  return formatTranslationOrSource(
    tree,
    translation,
    values,
    formats,
    locale,
    // Without a lookup the caller renders the source, in the locale it gives.
    lookupTranslation ? getI18nConfig().getDefaultLocale() : locale,
    hash,
    site.maxChars
  );
}

function formatTranslationOrSource(
  tree: MessageTree,
  translation: MessageTree | undefined,
  values: Record<string, unknown>,
  formats: MessageFormats,
  locale: string,
  defaultLocale: string,
  hash: string,
  maxChars: number | undefined
): string {
  let outputLocale = defaultLocale;
  let output: string | undefined;
  // An empty translation is the text '', not a missing one.
  if (translation !== undefined) {
    try {
      output = formatTree(translation, locale, values, formats);
      outputLocale = locale;
    } catch (error) {
      warnOnce(
        `format:${locale}:${hash}`,
        createTranslationFormatWarning(locale, hash, error)
      );
    }
  }
  output ??= formatTree(tree, defaultLocale, values, formats);
  return maxChars == null
    ? output
    : getI18nConfig().formatCutoff(output, { locale: outputLocale, maxChars });
}

/** The lookup options of a tree in `locale`, hashing it unless `$_hash` is set. */
export function createMessageTreeLookupOptions(
  tree: MessageTree,
  locale: string,
  metadata: MessageTreeMetadata
): MessageTreeLookupOptions {
  const { context, maxChars, requiresReview } = metadata;
  return {
    $format: 'MESSAGE_TREE',
    $locale: locale,
    $context: context,
    $maxChars: maxChars,
    $requiresReview: requiresReview,
    $_hash: hashMessageTree(tree, metadata),
  };
}

function createTranslationFormatWarning(
  locale: string,
  hash: string,
  error: unknown
): string {
  return createGtI18nDiagnostic({
    severity: 'Warning',
    whatHappened: `Formatting the "${locale}" translation of message ${hash} failed`,
    reassurance: 'The source message was rendered instead',
    details: formatDiagnosticErrorDetails(error),
  });
}

function createInvalidTreeTranslationWarning(
  locale: string,
  hash: string
): string {
  return createGtI18nDiagnostic({
    severity: 'Warning',
    whatHappened: `The "${locale}" translation of message ${hash} is not a message tree`,
    reassurance: 'The source message was rendered instead',
    fix: 'Regenerate the translations for this locale',
  });
}

// Trees that passed validation. A catalog keeps the same object for an entry
// until it is replaced, so each is validated once.
const validTrees = new WeakSet<object>();

function lookupTreeTranslation(
  value: unknown,
  locale: string,
  hash: string
): MessageTree | undefined {
  if (value == null) return undefined;
  if (typeof value === 'string') return value;
  // Statically gated so bundlers drop the validator from production builds,
  // where a tree that does not format renders the source.
  if (process.env.NODE_ENV !== 'production') {
    if (typeof value === 'object' && validTrees.has(value)) {
      return value as MessageTree;
    }
    if (isMessageTree(value)) {
      validTrees.add(value as object);
      return value;
    }
    warnOnce(
      `invalid:${locale}:${hash}`,
      createInvalidTreeTranslationWarning(locale, hash)
    );
    return undefined;
  }
  return value as MessageTree;
}

function formatTree(
  tree: MessageTree,
  locale: string,
  values: Record<string, unknown>,
  formats: MessageFormats
): string {
  // Text needs no formatting.
  if (typeof tree === 'string') return tree;
  // The config resolves custom aliases, which must not reach Intl as
  // language codes, and formats in its time zone.
  const formatted = getI18nConfig().formatMessageTree(tree, {
    locale,
    values,
    formats,
  });
  return Array.isArray(formatted) ? formatted.join('') : String(formatted);
}

const warned = new Set<string>();
// Keys are per message and locale; the cap bounds memory in long-lived servers.
const MAX_WARNED_KEYS = 1000;

function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return;
  if (warned.size >= MAX_WARNED_KEYS) warned.clear();
  warned.add(key);
  logger.warn(message);
}
