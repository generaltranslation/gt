import {
  getI18nConfig,
  getLiveSwitch,
} from '@generaltranslation/react-core/pure';
import { defaultResetLocaleCookieName } from 'gt-i18n/internal/cookies';
import {
  LocaleCandidates,
  WritableConditionStoreInterface,
  type WritableConditionStoreParams,
} from 'gt-i18n/internal';
import { getCookieValue, setCookieValue } from './cookies';
import {
  getTaskNavigatorLocales,
  readBrowserLocale,
} from './readBrowserLocale';
import { GetEnableI18n, GetLocale, GetRegion } from '../i18n-cache/types';

type SerializedBrowserConditionStoreState = {
  locale: string;
  region: string | undefined;
  enableI18n: boolean;
};
export type ReloadType = (state: SerializedBrowserConditionStoreState) => void;

export const syncLiveSwitch = (
  state: SerializedBrowserConditionStoreState
): Promise<unknown> | boolean => {
  const live = getLiveSwitch();
  if (!live?.r) return false;
  const res = live.r(state);
  return res && typeof (res as PromiseLike<unknown>).then === 'function'
    ? (res as Promise<unknown>)
    : true;
};

export const reloadPage = (
  state: SerializedBrowserConditionStoreState
): Promise<unknown> | boolean => {
  if (typeof window === 'undefined') return false;
  const result = syncLiveSwitch(state);
  if (result !== false) return result;
  window.location.reload();
  return false;
};

const getCookie = (cookieName: string) => getCookieValue({ cookieName });
const setCookie = (cookieName: string, value: string) =>
  setCookieValue({ cookieName, value });

/**
 * The configuration for the BrowserConditionStore
 * @param {GetLocale} getLocale - The function to get the locale
 */
export type BrowserConditionStoreParams = WritableConditionStoreParams & {
  _getLocale?: GetLocale;
  _getRegion?: GetRegion;
  _getEnableI18n?: GetEnableI18n;
  _reload?: ReloadType;
};

function getBrowserEnableI18n(customGetEnableI18n?: GetEnableI18n): boolean {
  // App Router does not resolve this preference on the server yet, so retain
  // its existing client behavior rather than accepting the server's true.
  const cookieEnableI18n = getCookie(getI18nConfig().getEnableI18nCookieName());
  if (cookieEnableI18n === undefined) {
    return customGetEnableI18n?.() ?? true;
  }
  return cookieEnableI18n === 'true';
}

/**
 * Condition store implementation for Browser.
 */
export class BrowserConditionStore implements WritableConditionStoreInterface {
  private customReload: ReloadType;
  private customGetLocale?: GetLocale;
  private customGetRegion?: GetRegion;
  private customGetEnableI18n?: GetEnableI18n;

  constructor(config: BrowserConditionStoreParams) {
    this.customReload = config._reload ?? reloadPage;
    this.customGetLocale = config._getLocale;
    this.customGetRegion = config._getRegion;
    this.customGetEnableI18n = config._getEnableI18n;
    this.updateLocale(config.locale);
    if (config.region !== undefined) this.updateRegion(config.region);
    this.updateEnableI18n(config.enableI18n ?? true);
  }

  getLocale = (): string =>
    getLiveSwitch()?.l?.() ?? getBrowserLocale(this.customGetLocale);

  setLocale = (locale: LocaleCandidates): void => {
    this.updateLocale(locale);
    setCookie(defaultResetLocaleCookieName, 'true');
    this.reload();
  };

  getRegion = (): string | undefined =>
    getCookie(getI18nConfig().getRegionCookieName()) ||
    this.customGetRegion?.();

  setRegion = (region: string | undefined): void => {
    this.updateRegion(region);
    this.reload();
  };

  getEnableI18n = (): boolean =>
    getLiveSwitch()?.g?.() ?? getBrowserEnableI18n(this.customGetEnableI18n);

  setEnableI18n = (enableI18n: boolean): void => {
    this.updateEnableI18n(enableI18n);
    this.reload();
  };

  subscribe = (listener: () => void): (() => void) => {
    return getLiveSwitch()?.u?.(listener) ?? (() => undefined);
  };

  /**
   * Soft locale update
   */
  updateLocale = (locale: LocaleCandidates): void => {
    const i18nConfig = getI18nConfig();
    setCookie(
      i18nConfig.getLocaleCookieName(),
      i18nConfig.resolveSupportedLocale(locale)
    );
  };

  /**
   * Soft region update
   */
  updateRegion = (region: string | undefined): void => {
    setCookie(getI18nConfig().getRegionCookieName(), region ?? '');
  };

  /**
   * Soft enableI18n update
   */
  updateEnableI18n = (enableI18n: boolean): void => {
    setCookie(
      getI18nConfig().getEnableI18nCookieName(),
      enableI18n ? 'true' : 'false'
    );
  };

  /**
   * Condition store updates come from either the server or the client.
   * Trigger this reload when we update a value in the condition store from
   * the client.
   */
  reload = (): void => {
    const state = {
      locale: getBrowserLocale(this.customGetLocale),
      region: this.getRegion(),
      enableI18n: getBrowserEnableI18n(this.customGetEnableI18n),
    };
    this.customReload(state);
  };
}

// Matching the candidates to a configured locale costs more than rendering a
// message, so the last match is kept.
let lastMatch:
  | { config: unknown; candidates: string; locale: string }
  | undefined;

// The cookie and the navigator are read once per task, so most calls find
// both as they were and have nothing to match.
let lastRead:
  | {
      config: unknown;
      cookie: string | undefined;
      languages: readonly string[];
      locale: string;
    }
  | undefined;

function getBrowserLocale(getLocale?: GetLocale): string {
  const i18nConfig = getI18nConfig();
  const cookieName = i18nConfig.getLocaleCookieName();
  // A custom reader may answer differently on every call.
  if (getLocale) {
    const candidates = readBrowserLocale(cookieName);
    candidates.push(getLocale());
    return matchLocale(i18nConfig, candidates);
  }
  const cookie = getCookieValue({ cookieName });
  const languages = getTaskNavigatorLocales();
  if (
    lastRead?.config !== i18nConfig ||
    lastRead.cookie !== cookie ||
    lastRead.languages !== languages
  ) {
    lastRead = {
      config: i18nConfig,
      cookie,
      languages,
      locale: matchLocale(i18nConfig, readBrowserLocale(cookieName)),
    };
  }
  return lastRead.locale;
}

function matchLocale(
  i18nConfig: ReturnType<typeof getI18nConfig>,
  candidates: string[]
): string {
  const key = candidates.join();
  if (lastMatch?.config !== i18nConfig || lastMatch.candidates !== key) {
    lastMatch = {
      config: i18nConfig,
      candidates: key,
      locale: i18nConfig.resolveSupportedLocale(candidates),
    };
  }
  return lastMatch.locale;
}
