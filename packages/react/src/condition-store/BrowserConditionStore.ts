import { getI18nConfig } from '@generaltranslation/react-core/pure';
import { defaultResetLocaleCookieName } from '@generaltranslation/web/cookies';
import {
  ConditionStoreInterface,
  type ConditionStoreParams,
  type ConfiguredLocale,
} from 'gt-i18n/internal';
import { getCookieValue, setCookieValue } from './cookies';
import {
  getTaskNavigatorLocales,
  readBrowserLocale,
} from './readBrowserLocale';
import { GetLocale } from '../i18n-cache/types';

type SerializedBrowserConditionStoreState = {
  locale: string;
};
export type ReloadType = (state: SerializedBrowserConditionStoreState) => void;

/**
 * The configuration for the BrowserConditionStore
 * @param {GetLocale} getLocale - The function to get the locale
 */
export type BrowserConditionStoreParams = ConditionStoreParams & {
  /** @internal Custom locale reader used by framework integrations. */
  _getLocale?: GetLocale;
  /** @internal Custom reload handler invoked after writing the locale cookie. */
  _reload?: ReloadType;
};

/**
 * Condition store implementation for Browser.
 */
export class BrowserConditionStore implements ConditionStoreInterface {
  readonly changesExternally = true;
  private customReload: ReloadType;
  private customGetLocale?: GetLocale;
  private unpersisted?: {
    locale: ConfiguredLocale;
    cookie: string | undefined;
  };

  constructor(config: BrowserConditionStoreParams) {
    this.customReload =
      config._reload ??
      (() =>
        typeof window !== 'undefined' ? window.location.reload() : undefined);
    this.customGetLocale = config._getLocale;
    this.updateLocale(config.locale);
  }

  getLocale = (): string => {
    if (this.unpersisted) {
      const cookieName = getI18nConfig().getLocaleCookieName();
      if (getCookieValue({ cookieName }) === this.unpersisted.cookie)
        return this.unpersisted.locale;
      this.unpersisted = undefined;
    }
    return getBrowserLocale(this.customGetLocale);
  };

  setLocale = (locale: ConfiguredLocale): void => {
    this.updateLocale(locale);
    setCookieValue({
      cookieName: defaultResetLocaleCookieName,
      value: 'true',
    });
    this.reload();
  };

  /**
   * Soft locale update
   */
  updateLocale = (locale: ConfiguredLocale): void => {
    const cookieName = getI18nConfig().getLocaleCookieName();
    setCookieValue({ cookieName, value: locale });
    // Browsers can silently ignore a write; only a later cookie change overrides the selection.
    const cookie = getCookieValue({ cookieName });
    this.unpersisted = cookie === locale ? undefined : { locale, cookie };
  };

  /**
   * Condition store updates come from either the server or the client.
   * Trigger this reload when we update a value in the condition store from
   * the client.
   */
  reload = (): void => {
    this.customReload({ locale: this.getLocale() });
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
