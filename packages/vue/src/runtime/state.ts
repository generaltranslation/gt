import {
  hasInjectionContext,
  inject,
  shallowRef,
  triggerRef,
  type App,
  type InjectionKey,
} from 'vue';
import {
  copyJson,
  createGlobalSingleton,
  createGT as createTag,
  createMessages,
  getI18nCache,
  getI18nConfig,
  isDevHotReloadEnabled,
  lookupSource,
  tellListeners,
  type CreateGTParams,
} from 'gt-i18n/internal';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import type { Content } from '@generaltranslation/format';
import type {
  CreateGTOptions,
  GTPlugin,
  GTState,
  TranslationCatalog,
} from '../types';
import { createCookieBackedLocale } from './localeCookie';

const gtContextKey = Symbol.for(
  'generaltranslation.gt-vue.context'
) as InjectionKey<GTState>;
const browserState = /* @__PURE__ */ createGlobalSingleton<{
  beforeInstall?: GTState;
  apps: { state: GTState; persist: () => void }[];
}>({
  namespace: 'vue',
  key: 'browserState',
  notInitialized: missingPlugin,
});

function browserOwner() {
  if (typeof document === 'undefined' || !browserState.isInitialized()) return;
  const { apps, beforeInstall } = browserState.get();
  return apps.at(-1)?.state ?? beforeInstall;
}

function onAppUnmount(app: App, release: () => void) {
  if ('onUnmount' in app && typeof app.onUnmount === 'function') {
    app.onUnmount(release);
  } else {
    // Vue 3.3 and 3.4 only expose component unmount hooks.
    app.mixin({
      unmounted() {
        if (this.$parent === null) release();
      },
    });
  }
}

/**
 * Create one plugin per app after initializeGT(), including one per SSR request.
 * @param options - Initial locale and optional server-rendered translations.
 */
export function createGT(options: CreateGTOptions = {}): GTPlugin {
  const { plugin, activate } = createGTRuntime(options, false);
  activate();
  return plugin;
}

export function createGTRuntime(options: CreateGTOptions, reload: boolean) {
  const config = getI18nConfig();
  const cache = getI18nCache();
  const defaultLocale = config.getDefaultLocale();
  const locale = shallowRef(
    createCookieBackedLocale(options, reload, isBrowserState)
  );
  const getLocale = () => locale.value.getLocale();
  const initial = locale.value.committed;
  const catalogs = new Map<string, TranslationCatalog | undefined>([
    [defaultLocale, {}],
  ]);
  if (options.translations !== undefined && initial !== defaultLocale) {
    // A missing snapshot entry means render source until an explicit load.
    const snapshot = options.translations[initial];
    catalogs.set(initial, snapshot && copyJson(snapshot));
  }
  const pending =
    process.env.NODE_ENV !== 'production' ? new Set<string>() : undefined;
  let request = 0;
  let startedInSource = false;

  function isBrowserState(): boolean {
    return browserOwner() === state;
  }

  function notify(target: string) {
    if (isBrowserState()) tellListeners(target);
  }

  async function load(target: string): Promise<TranslationCatalog> {
    try {
      const catalog = await cache.loadTranslationsOrThrow(target);
      catalogs.set(target, catalog);
      if (target === getLocale()) {
        triggerRef(locale);
        if (startedInSource && target === locale.value.committed) {
          startedInSource = false;
          notify(target);
        }
      }
      return catalog;
    } catch (error) {
      console.error(
        createDiagnosticMessage({
          source: 'gt-vue',
          severity: 'Error',
          whatHappened: `Translations could not be loaded for "${target}"`,
          fix: 'Check the translation loader and retry',
          details: formatDiagnosticErrorDetails(error),
        })
      );
      throw error;
    }
  }

  async function loadTranslations(candidate: string) {
    return copyJson(await load(config.resolveSupportedLocale(candidate)));
  }

  const setLocale: GTPlugin['setLocale'] = async (candidate) => {
    const target = config.resolveSupportedLocale(candidate);
    if (reload) {
      if (isBrowserState() && target !== getLocale())
        locale.value.setLocale(target);
      return;
    }
    const change = ++request;
    await load(target);
    if (change !== request) return;
    const previous = locale.value.committed;
    locale.value.setLocale(target);
    triggerRef(locale);
    startedInSource = false;
    if (previous !== target) notify(target);
  };

  function lookupTranslation<T extends Content>(
    options: Parameters<GTState['lookupTranslation']>[0],
    getSource: () => T
  ): T | undefined {
    const target = options.$locale ?? getLocale();
    if (target === defaultLocale) return undefined;
    const catalog = catalogs.get(target);
    const hash = options.$_hash;
    const translation = catalog?.[hash];
    if (
      process.env.NODE_ENV !== 'production' &&
      pending &&
      translation == null &&
      catalog &&
      isDevHotReloadEnabled(config)
    ) {
      const key = `${target}\n${hash}`;
      if (!pending.has(key)) {
        pending.add(key);
        void cache
          .lookupTranslationWithFallback(target, getSource(), options)
          .then(
            (entry) => {
              pending.delete(key);
              if (entry == null) return;
              const active = catalogs.get(target);
              if (!active || active[hash] != null) return;
              active[hash] = entry;
              if (target === getLocale()) triggerRef(locale);
            },
            (error: unknown) => {
              pending.delete(key);
              console.warn(
                createDiagnosticMessage({
                  source: 'gt-vue',
                  severity: 'Warning',
                  whatHappened: `A development translation could not be loaded for "${target}"`,
                  wayOut: 'Source content will render as a fallback',
                  details: formatDiagnosticErrorDetails(error),
                })
              );
            }
          );
      }
    }
    return translation as T | undefined;
  }

  const params: CreateGTParams = {
    getLocale,
    lookupTranslation: (tree, options) =>
      lookupTranslation(options, () => tree),
  };
  async function loadParams(): Promise<CreateGTParams> {
    const target = getLocale();
    if (!catalogs.has(target)) await load(target);
    return {
      getLocale: () => target,
      lookupTranslation:
        target === defaultLocale ? lookupSource : params.lookupTranslation,
    };
  }
  const state: GTState = {
    defaultLocale,
    timeZone: config.timeZone,
    getLocale,
    setLocale,
    lookupTranslation,
    loadTranslations,
    resolveFormattingLocale: (code) => config.resolveCanonicalLocale(code),
    t: createTag(params),
    m: createMessages(params),
    getGT: async () => createTag(await loadParams()),
    getMessages: async () => createMessages(await loadParams()),
  };
  function activate(app?: App) {
    if (typeof document === 'undefined') return;
    if (!browserState.isInitialized()) browserState.set({ apps: [] });
    const browser = browserState.get();
    const { apps } = browser;
    if (!app && apps.length) return;
    if (browserOwner() !== state) locale.value.persist();
    if (!app) {
      browser.beforeInstall = state;
      return;
    }
    browser.beforeInstall = undefined;
    const owner = { state, persist: locale.value.persist };
    apps.push(owner);
    onAppUnmount(app, () => {
      const index = apps.indexOf(owner);
      if (index === -1) return;
      apps.splice(index, 1);
      if (index === apps.length) apps.at(-1)?.persist();
    });
  }
  const plugin: GTPlugin = {
    getLocale,
    setLocale,
    getGT: state.getGT,
    getMessages: state.getMessages,
    loadTranslations,
    install(app) {
      app.provide(gtContextKey, state);
      activate(app);
      const target = getLocale();
      if (!catalogs.has(target)) {
        startedInSource = true;
        void load(target).catch(() => {});
      }
    },
  };
  return { plugin, state, activate };
}

function missingPlugin() {
  return createDiagnosticMessage({
    source: 'gt-vue',
    severity: 'Error',
    whatHappened: 'The GT Vue plugin is not installed',
    fix: 'Install the exact plugin returned by initializeGTSPA() with app.use(plugin), or call initializeGT() and install app.use(createGT()) for non-SPA usage',
  });
}

let fallbackState: GTState | undefined;

export function setFallbackState(state: GTState): void {
  fallbackState = state;
}

export function useGTState(): GTState {
  const state = inject(gtContextKey, fallbackState);
  if (!state) throw new Error(missingPlugin());
  return state;
}

export function getGTState(): GTState {
  const state = hasInjectionContext() ? inject(gtContextKey, null) : null;
  if (state) return state;
  if (fallbackState) return fallbackState;
  const owner = browserOwner();
  if (!owner) throw new Error(missingPlugin());
  return owner;
}
