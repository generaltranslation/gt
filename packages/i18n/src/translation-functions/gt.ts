import { defaultDefaultLocale } from '@generaltranslation/format/internal';
import type { MessageTree, MessageFormats } from '@generaltranslation/icu';
import type { MessageTreeHashMetadata } from 'generaltranslation/id';
import { formatCutoff, formatMessageTree } from 'generaltranslation/internal';
import {
  getI18nCache,
  isI18nCacheInitialized,
} from '../i18n-cache/singleton-operations';
import type { ReadonlyConditionStoreInterface } from '../i18n-cache/types';
import {
  getI18nConfig,
  isI18nConfigInitialized,
} from '../i18n-config/singleton-operations';
import { createGtI18nDiagnostic } from '../logs/diagnostics';
import logger from '../logs/logger';
import {
  isPublisherExpected,
  readFollowedConditionStore,
  readPublishedConditions,
  tellListenersOfArrival,
  type Published,
} from '../condition-store/currentConditions';
import { getRuntimeEnvironment } from '../utils/getRuntimeEnvironment';
import { buildSiteMessage, type Site, withSiteHash } from './buildMessage';
import type { CheckHoles } from './placeholders';
import {
  isPrecomputedMessage,
  type LookupTreeTranslation,
  type MessageTreeLookupOptions,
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
  getEnableI18n?: () => boolean;
  /**
   * Reads a tree's catalog entry, e.g. from a framework's translations
   * snapshot. Results are validated in development, like I18nCache entries.
   * Defaults to the I18nCache, with dev hot reload translating misses.
   */
  lookupTranslation?: LookupTreeTranslation;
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
  getEnableI18n,
  lookupTranslation = defaultLookupTranslation,
}: CreateGTParams): RenderTree {
  return (tree, values, formats, options, site) => {
    const enabled = getEnableI18n?.() ?? true;
    const locale = enabled ? getLocale() : getI18nConfig().getDefaultLocale();
    const lookup = lookupFor(lookupTranslation, enabled, locale);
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

/** The lookup a render asks, or none where the source is what renders. */
function lookupFor(
  lookupTranslation: LookupTreeTranslation,
  enabled: boolean,
  locale: string
): LookupTreeTranslation | undefined {
  // Disabled skips every lookup, including custom ones with default-locale entries.
  if (!enabled || lookupTranslation === lookupSource) return undefined;
  // The I18nCache gives a message in the default locale back as its own entry; one that was never set up goes to its lookup, which throws.
  const readsLoadedCache =
    lookupTranslation === defaultLookupTranslation && isI18nCacheInitialized();
  return readsLoadedCache && locale === getI18nConfig().getDefaultLocale()
    ? undefined
    : lookupTranslation;
}

/**
 * Creates a GT that resolves translations synchronously from the I18nCache.
 * The locale must already be loaded (see getGT) for translations to apply.
 */
export function createGT(params: CreateGTParams): GT {
  return createGTFrom(
    createRenderTree(params),
    createRenderPrecomputed(params)
  );
}

/** Renders a call site's precomputed message with the values a compiler passes after it. */
type RenderPrecomputed = (
  site: PrecomputedMessage,
  values: Record<string, unknown> | undefined,
  formats: MessageFormats | undefined
) => string;

function createRenderPrecomputed({
  getLocale,
  getEnableI18n,
  lookupTranslation = defaultLookupTranslation,
}: CreateGTParams): RenderPrecomputed {
  return (site, values, formats) => {
    const enabled = getEnableI18n?.() ?? true;
    const locale = enabled ? getLocale() : getI18nConfig().getDefaultLocale();
    return renderPrecomputedMessage(
      site,
      values,
      formats,
      locale,
      lookupFor(lookupTranslation, enabled, locale)
    );
  };
}

/** A GT over the two ways a call reaches it: a template, and a compiler's precomputed message. */
function createGTFrom(
  renderTree: RenderTree,
  renderPrecomputed: RenderPrecomputed
): GT {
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
      return renderPrecomputed(
        first,
        holes[0] as Record<string, unknown> | undefined,
        holes[1] as MessageFormats | undefined
      );
    }
    return isTemplateStringsArray(first)
      ? render({}, first, holes)
      : (strings: TemplateStringsArray, ...nested: unknown[]) =>
          render(first, strings, nested);
  };
  return gt as GT;
}

/** Loads the locale's translations, then returns a GT bound to that locale. */
export async function getGT(conditions: {
  locale: string;
  enableI18n: boolean;
}): Promise<GT> {
  return createGT(await loadCreateGTParams(conditions));
}

/** Loads the locale's translations, then returns params bound to that locale. */
export async function loadCreateGTParams({
  locale,
  enableI18n,
}: {
  locale: string;
  enableI18n: boolean;
}): Promise<CreateGTParams> {
  const cache = getI18nCache();
  const defaultLocale = getI18nConfig().getDefaultLocale();
  const boundLocale = enableI18n ? locale : defaultLocale;
  const conditions = {
    getLocale: () => locale,
    getEnableI18n: () => enableI18n,
  };
  if (boundLocale === defaultLocale) {
    return { ...conditions, lookupTranslation: lookupSource };
  }
  // Keeps the loaded locale even after its cache entry expires.
  const lookupTranslation = await cache.getLookupTranslation(boundLocale);
  return {
    ...conditions,
    lookupTranslation: withDevHotReload(lookupTranslation, (tree, options) =>
      // Every lookup is in the bound locale, so a miss goes into the kept
      // cache that later lookups read, even after the global entry expires.
      lookupTranslation.prefetchEntries
        ? lookupTranslation.prefetchEntries([{ content: tree, options }])
        : translateMiss(tree, options)
    ),
  };
}

/**
 * The lookup of a GT bound to the default locale, where a message is its own
 * entry: its GT asks nothing and hashes nothing. The binding holds when GT is
 * set up again with another default.
 */
export const lookupSource: LookupTreeTranslation = (tree) => tree;

function translateMiss(
  tree: MessageTree,
  options: MessageTreeLookupOptions
): Promise<unknown> {
  return getI18nCache().lookupTranslationWithFallback(
    options.$locale,
    tree,
    options
  );
}

/**
 * A miss in dev hot reload is sent for runtime translation, which later
 * lookups read. The listeners of `onLocaleChange()` are told once it arrives.
 */
function withDevHotReload(
  lookupTranslation: LookupTreeTranslation,
  translate: Published['translate'] = translateMiss
): LookupTreeTranslation {
  return (tree, options) => {
    const translation = lookupTranslation(tree, options);
    // Statically gated so bundlers drop it from production builds.
    if (
      process.env.NODE_ENV !== 'production' &&
      translation == null &&
      getI18nConfig().isDevHotReloadEnabled()
    ) {
      void translate(tree, options)
        .then(() => {
          // Only once the lookup finds it: a listener renders the message again, and would ask for one that never arrives forever.
          if (lookupTranslation(tree, options) != null) {
            tellListenersOfArrival();
          }
        })
        .catch(() => {});
    }
    return translation;
  };
}

const defaultLookupTranslation = /* @__PURE__ */ withDevHotReload(
  (tree, options) =>
    getI18nCache().lookupTranslation(options.$locale, tree, options)
);

/**
 * Renders a precomputed message from the I18nCache, as the GT of a createGT()
 * without `lookupTranslation` does once it has read `locale` and `enabled`;
 * a disabled caller passes the default locale.
 */
export function renderCachedMessage(
  site: PrecomputedMessage,
  values: Record<string, unknown> | undefined,
  formats: MessageFormats | undefined,
  locale: string,
  enabled: boolean
): string {
  return renderPrecomputedMessage(
    site,
    values,
    formats,
    locale,
    lookupFor(defaultLookupTranslation, enabled, locale)
  );
}

type Renderers = {
  renderTree: RenderTree;
  renderPrecomputed: RenderPrecomputed;
};

// The renderers of each source of the current conditions: a provider publishes new conditions when what it renders with changes, and a condition store is read as it renders.
const currentRenderers = new WeakMap<object, Renderers>();

function createCurrentRenderers(
  current: Published | ReadonlyConditionStoreInterface
): Renderers {
  let params: CreateGTParams;
  if ('getLocale' in current) {
    params = {
      getLocale: () => current.getLocale(),
      getEnableI18n: () => current.getEnableI18n(),
    };
  } else {
    const { locale, enableI18n, lookupTranslation, translate } = current;
    params = {
      getLocale: () => locale,
      getEnableI18n: () => enableI18n,
      // The source lookup stays itself, for which nothing is asked.
      lookupTranslation:
        lookupTranslation === lookupSource
          ? lookupSource
          : withDevHotReload(lookupTranslation, translate),
    };
  }
  return {
    renderTree: createRenderTree(params),
    renderPrecomputed: createRenderPrecomputed(params),
  };
}

/**
 * What the exported t and m render a message with: the conditions a provider
 * has published, else those of the condition store they were told to follow.
 * Undefined where they render the source: quietly while a provider is
 * expected and has not published yet, and as a reported misuse where GT was
 * never set up or, as on a server, nothing says whose locale is current.
 */
function readCurrentRenderers(
  name: 't' | 'm',
  tree: MessageTree
): Renderers | undefined {
  const current = readPublishedConditions() ?? readFollowedConditionStore();
  if (current) {
    let renderers = currentRenderers.get(current);
    if (!renderers) {
      renderers = createCurrentRenderers(current);
      currentRenderers.set(current, renderers);
    }
    return renderers;
  }
  if (isPublisherExpected()) return undefined;
  const setUp = isI18nConfigInitialized();
  const hook = name === 't' ? 'useGT()' : 'useMessages()';
  const getter = name === 't' ? 'getGT()' : 'getMessages()';
  const development = getRuntimeEnvironment() === 'development';
  const diagnostic = createGtI18nDiagnostic({
    severity: 'Error',
    whatHappened: setUp
      ? `${name}() cannot follow the locale of a request on a server`
      : `${name}() was called before GT was set up`,
    fix: setUp
      ? `In a component, use ${hook}; elsewhere in a request, await ${getter}`
      : 'Call initializeGT() before translating',
    wayOut: development ? undefined : 'The source message was rendered',
    details: `Message: "${Array.isArray(tree) ? tree.filter((node) => typeof node === 'string').join('') : tree}"`,
  });
  if (development) throw new Error(diagnostic);
  logger.error(diagnostic);
  return undefined;
}

/**
 * Renders a tree in the default locale: the config's, or the library's where
 * GT was never set up, which has no config.
 */
export function formatSource(
  tree: MessageTree,
  values: Record<string, unknown>,
  formats: MessageFormats,
  maxChars: number | undefined
): string {
  const config = isI18nConfigInitialized() ? getI18nConfig() : undefined;
  const locale = config?.getDefaultLocale() ?? defaultDefaultLocale;
  const formatted = config
    ? config.formatMessageTree(tree, { locale, values, formats })
    : formatMessageTree(tree, { locales: locale, values, formats });
  const output = Array.isArray(formatted)
    ? formatted.join('')
    : String(formatted);
  if (maxChars == null) return output;
  return config
    ? config.formatCutoff(output, { locale, maxChars })
    : formatCutoff(output, { locales: locale, maxChars });
}

/** The render path of the exported t and m. */
export function renderTreeWithCurrentConditions(name: 't' | 'm'): RenderTree {
  return (tree, values, formats, options, site) => {
    const renderers = readCurrentRenderers(name, tree);
    return renderers
      ? renderers.renderTree(tree, values, formats, options, site)
      : formatSource(tree, values, formats, options.maxChars);
  };
}

/**
 * Translates a message with the current locale: the one a provider has
 * published, else the one of a program set up with `initializeGT()` here or
 * with gt-react's `initializeGTSPA()`. It is for code outside components, on
 * the client side of a React app or in a program with one locale.
 *
 * Under a provider, call it where the text is needed, such as in an event
 * handler: it renders the source until the provider has mounted, so a call at
 * the top level of a module keeps the source. Write a module-level message
 * with `msg()` and render it with `m`. The other two setups have their
 * translations once the awaited initializer returns, so a call after it
 * works anywhere, the top level of a module included.
 *
 * In a component, use `useGT()`, which renders again when the locale changes;
 * on a server, `getGT()`.
 *
 * @example
 * t`Hello, ${{ name }}!`;
 * t({ context: 'button' })`Save`;
 */
export const t: GT = /* @__PURE__ */ createGTFrom(
  /* @__PURE__ */ renderTreeWithCurrentConditions('t'),
  (site, values, formats) => {
    const renderers = readCurrentRenderers('t', site.$_tree);
    return renderers
      ? renderers.renderPrecomputed(site, values, formats)
      : formatSource(
          site.$_tree,
          values ?? {},
          formats ?? site.$_formats ?? {},
          site.maxChars
        );
  }
);

export function isTemplateStringsArray(
  value: unknown
): value is TemplateStringsArray {
  return Array.isArray(value) && 'raw' in value;
}
