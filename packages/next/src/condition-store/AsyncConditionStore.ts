import {
  AsyncReadonlyConditionStoreInterface,
  type ConfiguredLocale,
  createConditionStoreSingleton,
  getI18nConfig,
} from 'gt-i18n/internal';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { cookiesEnabled } from '../utils/cookies';
import { cookies, headers } from 'next/headers';
import { noLocalesCouldBeDeterminedWarning } from '../errors/ssg';
import { defaultLocaleCookieName } from '@generaltranslation/web/cookies';
import { parseAcceptLanguage } from '@generaltranslation/web/server';
import { defaultLocaleHeaderName } from '../utils/headers';
import { AsyncLocalStorage } from 'node:async_hooks';
import { resolveLocaleOrDefault } from '../request/localeValidation';
import * as react from 'react';

// React 18 has no cache(); the computed key keeps bundlers from requiring the export.
const cache: typeof react.cache | undefined = react['cache'.trim() as 'cache'];

export type AsyncConditionStoreParams = {
  getLocale?: () => Promise<string>;
  headerName?: string;
  cookieName?: string;
  ignorePreferredLanguages?: boolean;
};

export const {
  getConditionStore: getAsyncConditionStore,
  setConditionStore: setAsyncConditionStore,
  isConditionStoreInitialized: isAsyncConditionStoreInitialized,
} = createConditionStoreSingleton<AsyncConditionStore>(
  createDiagnosticMessage({
    source: 'gt-next',
    severity: 'Error',
    whatHappened:
      'Cannot read request locale state before GT has been initialized',
    why: 'the internal ConditionStore singleton is unavailable in this server runtime',
    fix: "Import GT server APIs from the 'gt-next' or 'gt-next/server' entry points so initialization runs before use.",
    wayOut:
      'If this only happens in certain deployments (e.g. edge or serverless), check that your bundler preserves gt-next import side effects and resolves a single copy of the package.',
  })
);

/**
 * Server-side (app router) condition store
 *
 * Note that this gets used by RSC, but SSR (aka 'use client' bondary on server)
 * uses context to access this condition store
 */
export class AsyncConditionStore implements AsyncReadonlyConditionStoreInterface {
  private getLocaleFn: () => Promise<string>;
  private localeStore: AsyncLocalStorage<ConfiguredLocale>;

  constructor({
    getLocale,
    headerName = defaultLocaleHeaderName,
    cookieName = defaultLocaleCookieName,
    ignorePreferredLanguages = false,
  }: AsyncConditionStoreParams) {
    this.localeStore = new AsyncLocalStorage<ConfiguredLocale>();
    const readLocale = getLocale
      ? async () => resolveLocaleOrDefault(await getLocale())
      : createDefaultGetLocale({
          headerName,
          cookieName,
          ignorePreferredLanguages,
        });
    // One read per server render; outside a render, cache() calls through.
    this.getLocaleFn = cache ? cache(readLocale) : readLocale;
  }

  async getLocale() {
    // If a locale has been registered for this request, return it
    const registeredLocale = this.localeStore.getStore();
    if (registeredLocale) return registeredLocale;

    return this.getLocaleFn();
  }

  enterWith(locale: ConfiguredLocale) {
    this.localeStore.enterWith(locale);
  }
}

/**
 * Default behavior is to read from the headers and cookies
 * this can be overridden by the user
 */
function createDefaultGetLocale({
  headerName,
  cookieName,
  ignorePreferredLanguages,
}: {
  headerName: string;
  cookieName: string;
  ignorePreferredLanguages: boolean;
}): () => Promise<string> {
  return async () => {
    const preferredLocales: string[] = [];
    const headersList = await headers();

    // Language set by GT
    const headerLocale = headersList.get(headerName);
    if (headerLocale) {
      preferredLocales.push(headerLocale);
    }
    const cookieLocale = cookiesEnabled()
      ? (await cookies()).get(cookieName)
      : undefined;
    if (cookieLocale?.value) {
      preferredLocales.push(cookieLocale.value);
    }

    // Preferred languages
    if (!ignorePreferredLanguages) {
      preferredLocales.push(
        ...parseAcceptLanguage(headersList.get('accept-language'))
      );
    }

    // Warn if no locales found
    if (preferredLocales.length === 0 && !ignorePreferredLanguages) {
      console.warn(noLocalesCouldBeDeterminedWarning);
    }

    const i18nConfig = getI18nConfig();
    return (
      i18nConfig.determineLocale(preferredLocales) ||
      i18nConfig.getDefaultLocale()
    );
  };
}
