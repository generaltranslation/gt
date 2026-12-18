import type { Content } from '@generaltranslation/format';
import type { GT, M } from 'gt-i18n';
import type {
  I18nCacheConstructorParams,
  I18nConfigParams,
  LocaleCandidates,
  LookupOptions,
} from 'gt-i18n/internal';
import type { LocaleCookieConfig } from '@generaltranslation/web';
import type { App } from 'vue';

/** Hash-keyed message trees and rich content for one locale. */
export type TranslationCatalog = Record<string, Content>;
export type TranslationsSnapshot = Record<string, TranslationCatalog>;
export type LoadTranslations = (
  /** A supported locale in the spelling used by the config. */
  locale: string
) => Promise<TranslationCatalog>;

/** Shared configuration for the process, never a request's locale. */
export type InitializeGTOptions = I18nConfigParams &
  I18nCacheConstructorParams &
  LocaleCookieConfig;

export type CreateGTOptions = {
  /** Explicit locale or preferences, ahead of the cookie and browser languages. */
  locale?: LocaleCandidates;
  /** Pass the same snapshot to the server render and to hydration. */
  translations?: TranslationsSnapshot;
};

export type InitializeGTSPAOptions = InitializeGTOptions &
  Omit<CreateGTOptions, 'translations'>;

/** Install one plugin per Vue app, or per request when rendering on the server. */
export type GTPlugin = {
  /**
   * Provides this plugin to Vue via app.use(plugin).
   * @param app - Vue application instance.
   */
  install(app: App): void;
  getLocale(): string;
  /**
   * Preload without switching the active locale.
   * @param locale - Locale to match against the configured locales.
   */
  loadTranslations(locale: string): Promise<TranslationCatalog>;
  /**
   * Switch after loading, or persist and reload the page in an SPA.
   * @param locale - Locale or preference-ordered list of locales.
   */
  setLocale(locale: NonNullable<LocaleCandidates>): Promise<void>;
  getGT(): Promise<GT>;
  getMessages(): Promise<M>;
};

export type GTState = Omit<GTPlugin, 'install'> & {
  defaultLocale: string;
  timeZone: string;
  lookupTranslation<T extends Content>(
    options: LookupOptions & { $_hash: string; $locale?: string },
    getSource: () => T
  ): T | undefined;
  resolveFormattingLocale: (locale: string) => string;
  t: GT;
  m: M;
};
