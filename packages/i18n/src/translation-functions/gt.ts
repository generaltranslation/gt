import type { MessageTree, MessageFormats } from '@generaltranslation/icu';
import type { MessageTreeHashMetadata } from 'generaltranslation/id';
import { getI18nConfig } from '../i18n-config/singleton-operations';
import { buildSiteMessage, type Site, withSiteHash } from './buildMessage';
import type { CheckHoles } from './placeholders';
import {
  isPrecomputedMessage,
  type LookupTreeTranslation,
  type MessageTreeMetadata,
  type PrecomputedMessage,
  renderMessage,
  renderPrecomputedMessage,
} from './renderMessage';

/**
 * Translation key metadata. `context` disambiguates identical text; a
 * negative `maxChars` keeps the end of the text.
 */
export type GTOptions = MessageTreeHashMetadata;

type GTTag = <const H extends readonly unknown[]>(
  strings: TemplateStringsArray,
  ...holes: CheckHoles<H>
) => string;

/** t`...` or t({ context })`...` */
export type GT = GTTag & ((options: GTOptions) => GTTag);

export type CreateGTParams = {
  getLocale: () => string;
  /**
   * Reads a tree's catalog entry, e.g. from a framework's translations
   * snapshot or lookupCachedTranslation. Results are validated in development.
   */
  lookupTranslation: LookupTreeTranslation;
};

/** Renders a built tree, as a GT or an m does. */
export type RenderTree = (
  tree: MessageTree,
  values: Record<string, unknown>,
  formats: MessageFormats,
  options: MessageTreeMetadata,
  /** The call site of a template that keeps its tree's hash. */
  site?: Site
) => string;

/**
 * The render path shared by createGT and createMessages: resolves the locale,
 * looks up the tree's translation and renders it.
 */
export function createRenderTree({
  getLocale,
  lookupTranslation,
}: CreateGTParams): RenderTree {
  return (tree, values, formats, options, site) => {
    const locale = getLocale();
    const lookup = lookupFor(lookupTranslation, locale);
    return renderMessage(
      tree,
      values,
      formats,
      locale,
      // Only a lookup reads the hash.
      site && lookup ? withSiteHash(site, options) : options,
      lookup
    );
  };
}

/**
 * The lookup of a GT bound to the default locale, where a message is its own
 * entry: its GT asks nothing and hashes nothing. The binding holds when GT is
 * set up again with another default.
 */
export const lookupSource: LookupTreeTranslation = (tree) => tree;

// Only lookupCachedTranslation can skip the default-locale lookup once the cache exists.
export const CACHED = '_gtCacheInitialized';

/** The lookup a render asks, or none where the source is what renders. */
export function lookupFor(
  lookupTranslation: LookupTreeTranslation & { [CACHED]?: () => boolean },
  locale: string
): LookupTreeTranslation | undefined {
  if (lookupTranslation === lookupSource) return undefined;
  // The I18nCache gives a message in the default locale back as its own entry; one that was never set up goes to its lookup, which throws.
  return lookupTranslation[CACHED]?.() &&
    locale === getI18nConfig().getDefaultLocale()
    ? undefined
    : lookupTranslation;
}

/**
 * Creates a GT that resolves translations synchronously from the supplied lookup.
 */
export function createGT(params: CreateGTParams): GT {
  const renderTree = createRenderTree(params);
  const { getLocale, lookupTranslation } = params;
  const render = (
    options: GTOptions & Pick<MessageTreeMetadata, '$_hash'>,
    strings: TemplateStringsArray,
    holes: unknown[]
  ): string => {
    const { tree, values, formats, site } = buildSiteMessage(strings, holes);
    return renderTree(tree, values, formats, options, site);
  };
  const gt = (
    first: TemplateStringsArray | GTOptions | PrecomputedMessage,
    ...holes: unknown[]
  ) => {
    // A compiler passes the call site's precomputed message with its values.
    if (isPrecomputedMessage(first)) {
      const locale = getLocale();
      return renderPrecomputedMessage(
        first,
        holes[0] as Record<string, unknown> | undefined,
        holes[1] as MessageFormats | undefined,
        locale,
        lookupFor(lookupTranslation, locale)
      );
    }
    return isTemplateStringsArray(first)
      ? render({}, first, holes)
      : (strings: TemplateStringsArray, ...nested: unknown[]) =>
          render(first, strings, nested);
  };
  return gt as GT;
}

export function isTemplateStringsArray(
  value: unknown
): value is TemplateStringsArray {
  return Array.isArray(value) && 'raw' in value;
}
