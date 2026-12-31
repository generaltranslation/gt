import { getContext, setContext } from 'svelte';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import {
  getI18nCache,
  getI18nConfig,
  type LookupOptions,
} from 'gt-i18n/internal';
import type { Content } from '@generaltranslation/format';
import { resolveLocale } from './config.js';
import { activeRoot, readLocaleCookie, spa, syncBrowser } from './browser.js';

const GT_CONTEXT = Symbol.for('gt-svelte.context');

/** Reactive locale and render snapshot for one provider or browser SPA. */
export class GTState {
  locale = $state('');
  revision = $state(0);
  readonly #readonly: boolean;
  readonly #parent: GTState | undefined;
  #request = 0;
  #ready = false;
  #translations: Record<string, Content> | undefined;
  #displaced = new Map<string, () => void>();
  mounted = false;

  constructor(locale: string, readonly = false, parent?: GTState) {
    this.locale = locale;
    this.#readonly = readonly;
    this.#parent = parent;
  }

  /** Returns whether the initial locale still needs loading after child onMount callbacks. */
  mount(requestedLocale: string, persist = true): boolean {
    this.mounted = true;
    this.#ready = this.locale === requestedLocale;
    syncBrowser(this, this.#ready ? 'ready' : 'fallback', persist);
    return !this.#ready && this.#request === 0;
  }

  restore(): void {
    if (this.#translations) this.hydrate(this.locale, this.#translations);
    syncBrowser(this, this.#ready ? 'ready' : 'fallback');
  }

  release(newerRoots: readonly GTState[]): void {
    for (const [locale, restore] of this.#displaced) {
      const next = newerRoots.find((root) => root.#displaced.has(locale));
      if (next) next.#displaced.set(locale, restore);
      else restore();
    }
  }

  invalidate(): void {
    this.revision += 1;
  }

  async setLocale(locale: string | string[], startup = false): Promise<void> {
    if (this.#readonly) {
      throw new Error(
        createDiagnosticMessage({
          source: 'gt-svelte',
          severity: 'Error',
          whatHappened: 'Cannot change the locale outside <GTProvider>',
          fix: 'Wrap your app in <GTProvider> or await initializeGTSPA()',
        })
      );
    }
    const resolved = resolveLocale(locale);
    const request = ++this.#request;
    const cache = getI18nCache();
    const cookie = startup ? readLocaleCookie() : undefined;
    const snapshot = await cache.loadTranslationsOrThrow(resolved);
    if (request !== this.#request || cache !== getI18nCache()) return;
    this.#translations = snapshot;
    this.showLocale(resolved, !startup || cookie === readLocaleCookie());
  }

  showLocale(locale: string, persist = true): void {
    this.#request += 1;
    this.#ready = true;
    const changed = locale !== this.locale;
    this.locale = locale;
    this.invalidate();
    syncBrowser(this, changed ? 'changed' : 'ready', persist);
  }

  hydrate(locale: string, translations: Record<string, Content>): void {
    this.#translations = translations;
    // Only the browser root's snapshot belongs in the shared catalog.
    if (
      this.#parent ||
      typeof window === 'undefined' ||
      (this.mounted && activeRoot() !== this)
    ) {
      return;
    }
    const restore = getI18nCache().replaceTranslations(
      locale,
      $state.snapshot<Record<string, unknown>>(translations) as Record<
        string,
        Content
      >
    );
    if (!this.#displaced.has(locale)) this.#displaced.set(locale, restore);
  }

  lookupTranslation(
    locale: string,
    content: Content,
    options: LookupOptions
  ): Content | undefined {
    // A dev translation may have arrived without the provider props changing.
    const _revision = this.revision;
    const hash = options.$_hash;
    const translation = hash && this.#translations?.[hash];
    if (translation != null) return translation;
    if (this.#parent?.locale === locale) {
      return this.#parent.lookupTranslation(locale, content, options);
    }
    // Neither SSR nor the first hydration render can see another provider's cache entries.
    return this.mounted
      ? getI18nCache().lookupTranslation(locale, content, options)
      : undefined;
  }
}

export function setGTState(state: GTState): void {
  setContext(GT_CONTEXT, state);
}

export function getParentGTState(): GTState | undefined {
  return getContext<GTState | undefined>(GT_CONTEXT);
}

export function getGTState(): GTState {
  return (
    getParentGTState() ??
    spa ??
    new GTState(getI18nConfig().getDefaultLocale(), true)
  );
}
