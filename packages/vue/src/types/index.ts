import type { LocaleConfig, JsxChildren } from '@generaltranslation/format';
import type { App, Ref } from 'vue';

/**
 * A hash-keyed locale catalog containing either plain STRING translations or
 * structured rich-content translations consumed by {@link T}.
 */
export type TranslationCatalog = Record<string, JsxChildren>;

/**
 * Loads the complete translation catalog for one locale.
 *
 * Return an empty object when a locale has no catalog. {@link createGT}
 * caches successful results and deduplicates concurrent requests.
 *
 * @returns The locale's translation catalog.
 */
export type LoadTranslations = (
  /** Locale code requested by the active GT plugin. */
  locale: string
) => Promise<TranslationCatalog>;

/**
 * Options supported by gt-vue plain-string lookups.
 *
 * Plain-string lookups intentionally do not support `$maxChars`, `$format`,
 * ICU syntax, or interpolation variables. Rich {@link T} translations have
 * their own metadata props.
 */
export type GTStringOptions = {
  /** Static context string included in the source hash to disambiguate identical strings. */
  $context?: string;
};

/**
 * Performs a synchronous STRING catalog lookup.
 *
 * @returns The translated string, or `message` when no entry exists.
 */
export type GTFunction = (
  /** Static source string to translate. Braces remain literal. */
  message: string,
  /**
   * Optional static context metadata used to disambiguate identical strings.
   * @defaultValue {}
   */
  options?: GTStringOptions
) => string;

/**
 * Resolves strings registered by {@link msg}, raw source strings, and nullish
 * values.
 *
 * @returns A translation for string input; nullish input is returned as-is.
 */
export type MessagesFunction = <T extends string | null | undefined>(
  /** Encoded message, raw source string, null, or undefined. */
  message: T,
  /**
   * Context for raw source strings. Encoded metadata takes precedence.
   * @defaultValue {}
   */
  options?: GTStringOptions
) => T extends string ? string : T;

/**
 * Options used to create an isolated gt-vue plugin instance.
 *
 * `defaultLocale` is the source and fallback locale, so the loader is never
 * called for it. `customMapping` aliases apply to locale-sensitive formatting
 * and plural selection; catalog loading and persisted locale values keep the
 * alias.
 */
export type CreateGTOptions = Pick<LocaleConfig, 'customMapping'> & {
  /** Locale the source text is written in. */
  defaultLocale: string;
  /** Async catalog loader called once for each uncached locale. */
  loadTranslations?: LoadTranslations;
  /**
   * Explicit initial locale. Wins over the browser cookie during hydration;
   * when omitted, the cookie wins over `defaultLocale`.
   */
  locale?: string;
  /**
   * Browser cookie name used to persist the active locale.
   * @defaultValue defaultLocaleCookieName
   */
  localeCookieName?: string;
};

/**
 * Options used to initialize the browser-only SPA runtime.
 *
 * `locales` and `customMapping` are accepted so a `gt.config.json` object can
 * be passed directly. Catalog availability is still determined by
 * {@link loadTranslations}. Unsupported persisted or requested locales fall
 * back to `defaultLocale`.
 */
export type InitializeGTSPAOptions = CreateGTOptions &
  Pick<LocaleConfig, 'locales' | 'localeMatcher'>;

/**
 * Vue plugin returned by {@link createGT} or `initializeGTSPA()`.
 *
 * Install it with `app.use(plugin)`. Its locale and catalog cache are scoped
 * to that plugin instance.
 */
export type GTPlugin = {
  /** Returns the active locale for this plugin instance. */
  getLocale(): string;
  /**
   * Provides the GT state to a Vue application. Usually called by `app.use`.
   *
   * @param app - Vue application instance to provide GT state to.
   */
  install(app: App): void;
  /**
   * Preloads and caches a locale without changing the active locale. The
   * default locale is already represented by source text and is not loaded.
   *
   * @param locale - Locale code or configured custom alias to preload.
   */
  loadTranslations(locale: string): Promise<TranslationCatalog>;
  /**
   * Changes the active locale.
   *
   * Plugins from {@link createGT} load the locale before updating reactive
   * consumers. Plugins from `initializeGTSPA()` persist it and reload the
   * document so module-level translations execute again; until that reload,
   * the current page retains the locale it initialized with.
   *
   * @param locale - Target locale code or configured custom alias to activate.
   */
  setLocale(locale: string): Promise<void>;
};

/** @internal Reactive state scoped to one installed plugin instance. */
export type GTState = {
  defaultLocale: string;
  getCatalog(): TranslationCatalog;
  getLocale(): string;
  loadTranslations(locale: string): Promise<TranslationCatalog>;
  /** @internal Resolves aliases for locale-sensitive formatting. */
  resolveFormattingLocale?: (locale: string) => string;
  revision: Ref<number>;
  setLocale(locale: string): Promise<void>;
};
