import { getContext, setContext } from 'svelte';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import {
  getI18nCache,
  getI18nConfig,
  type LookupOptions,
} from 'gt-i18n/internal';
import type { Content } from '@generaltranslation/format';
import { resolveLocale } from './config';
import { spa, syncBrowser } from './browser';

const GT_CONTEXT = Symbol.for('gt-svelte.context');

/** Reactive locale and render snapshot for one provider or browser SPA. */
export class GTState {
  locale = $state('');
  revision = $state(0);
  readonly #readonly: boolean;
  readonly #parent: GTState | undefined;
  #request = 0;
  #translations: Record<string, Content> | undefined;
  mounted = false;

  constructor(locale: string, readonly = false, parent?: GTState) {
    this.locale = locale;
    this.#readonly = readonly;
    this.#parent = parent;
  }

  /** Returns whether the initial locale still needs loading after child onMount callbacks. */
  mount(requestedLocale: string): boolean {
    this.mounted = true;
    const ready = this.locale === requestedLocale;
    syncBrowser(this, ready ? 'ready' : 'fallback');
    return !ready && this.#request === 0;
  }

  invalidate(): void {
    this.revision += 1;
  }

  async setLocale(locale: string | string[]): Promise<void> {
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
    const snapshot = await getI18nCache().loadTranslationsOrThrow(resolved);
    if (request !== this.#request) return;
    this.#translations = snapshot;
    this.showLocale(resolved);
  }

  showLocale(locale: string): void {
    this.#request += 1;
    const changed = locale !== this.locale;
    this.locale = locale;
    this.invalidate();
    syncBrowser(this, changed ? 'changed' : 'ready');
  }

  hydrate(locale: string, translations: Record<string, Content>): void {
    this.#translations = translations;
    // Only the browser root's snapshot belongs in the shared catalog.
    if (this.#parent || typeof window === 'undefined') return;
    getI18nCache().updateTranslations({
      [locale]: $state.snapshot<Record<string, unknown>>(
        translations
      ) as Record<string, Content>,
    });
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
