import {
  createGT as createTag,
  createMessages,
  getI18nCache,
  getI18nConfig,
  initializeTestCatalog,
  lookupCachedTranslation,
} from 'gt-i18n/internal';
import { localeCookie } from './runtime/config';
import { getGTState, setFallbackState } from './runtime/state';
import type {
  CreateGTOptions,
  GTPlugin,
  GTState,
  InitializeGTSPAOptions,
} from './types';

export * from './index';
export type { InitializeGTSPAOptions } from './types';

const params = {
  getLocale: () => getGTState().getLocale(),
  lookupTranslation: lookupCachedTranslation,
};
export const t = /* @__PURE__ */ createTag(params);
export const m = /* @__PURE__ */ createMessages(params);

/** Render a fixed locale with an optional catalog, without a loader or plugin. */
export function initializeGT(
  config: Parameters<typeof initializeTestCatalog>[0] &
    Pick<InitializeGTSPAOptions, 'localeCookieName'>
): void {
  const { locale } = initializeTestCatalog(config);
  localeCookie.configure(config);
  const settings = getI18nConfig();
  const cache = getI18nCache();
  const state: GTState = {
    defaultLocale: settings.getDefaultLocale(),
    timeZone: settings.timeZone,
    getLocale: () => locale,
    async setLocale() {},
    getGT: async () => t,
    getMessages: async () => m,
    loadTranslations: (target) => cache.loadTranslations(target),
    resolveFormattingLocale: (code) => settings.resolveCanonicalLocale(code),
    lookupTranslation: (options, getSource) =>
      cache.lookupTranslation(locale, getSource(), options),
    t,
    m,
  };
  setFallbackState(state);
}

export function createGT(_options?: CreateGTOptions): GTPlugin {
  const { getLocale, getGT, getMessages, setLocale, loadTranslations } =
    getGTState();
  return {
    getLocale,
    getGT,
    getMessages,
    setLocale,
    loadTranslations,
    install() {},
  };
}

export async function initializeGTSPA(
  config: InitializeGTSPAOptions
): Promise<GTPlugin> {
  initializeGT(config);
  return createGT();
}
