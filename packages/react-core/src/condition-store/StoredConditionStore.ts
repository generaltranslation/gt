import {
  markStartedInSource,
  WritableConditionStore,
  type LocaleCandidates,
} from 'gt-i18n/internal';
import { getI18nConfig } from '../setup/i18nConfig';

export type Conditions = {
  locale: string;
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
  protected abstract write(name: string, value: string): void;

  constructor() {
    const i18nConfig = getI18nConfig();
    // A subclass can be asked for what it saved only once the store exists.
    super({ locale: i18nConfig.getDefaultLocale() });
    this.locale = i18nConfig.resolveSupportedLocale(
      this.readLocale(i18nConfig.getLocaleCookieName())
    );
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
}
