import {
  markStartedInSource,
  WritableConditionStore,
  type LocaleCandidates,
} from 'gt-i18n/internal';
import { getI18nConfig } from '../setup/i18nConfig';

export type Conditions = {
  locale: string;
  region: string | undefined;
  enableI18n: boolean;
};

/**
 * The condition store of an app that serves one user: it starts from what the
 * platform saved and saves each change, under the names and in the values of
 * the web's cookies. A subclass says where the platform keeps them: cookies
 * in a browser, native storage in an app.
 */
export abstract class StoredConditionStore extends WritableConditionStore {
  /** The locale saved under `name`, then the platform's own languages. */
  protected abstract readLocale(name: string): LocaleCandidates;
  protected abstract read(name: string): string | undefined;
  protected abstract write(name: string, value: string): void;

  constructor() {
    const i18nConfig = getI18nConfig();
    // A subclass can be asked for what it saved only once the store exists.
    super({ locale: i18nConfig.getDefaultLocale() });
    this.locale = i18nConfig.resolveSupportedLocale(
      this.readLocale(i18nConfig.getLocaleCookieName())
    );
    // An empty region is no region.
    this.region = this.read(i18nConfig.getRegionCookieName()) || undefined;
    // On unless the saved value says otherwise.
    this.enableI18n =
      (this.read(i18nConfig.getEnableI18nCookieName()) ?? 'true') === 'true';
    // Nothing has loaded yet, so any locale but the default renders the source for now.
    if (this.locale !== i18nConfig.getDefaultLocale()) {
      markStartedInSource(this);
    }
  }

  // Each change is saved first, so a storage that throws leaves the store unchanged.
  setLocale = (candidates: LocaleCandidates): void => {
    const i18nConfig = getI18nConfig();
    const locale = i18nConfig.resolveSupportedLocale(candidates);
    this.write(i18nConfig.getLocaleCookieName(), locale);
    this.locale = locale;
  };

  setRegion = (region: string | undefined): void => {
    this.write(getI18nConfig().getRegionCookieName(), region ?? '');
    this.region = region;
  };

  setEnableI18n = (enableI18n: boolean): void => {
    this.write(
      getI18nConfig().getEnableI18nCookieName(),
      enableI18n ? 'true' : 'false'
    );
    this.enableI18n = enableI18n;
  };
}
