import type { ConditionStoreInterface } from '../i18n-cache/types';
import type { ConfiguredLocale } from '../i18n-config/I18nConfig';

export type ConditionStoreParams = {
  locale: ConfiguredLocale;
};

/** A condition store that keeps the locale in memory. */
export class ConditionStore implements ConditionStoreInterface {
  protected locale: ConfiguredLocale;

  constructor({ locale }: ConditionStoreParams) {
    this.locale = locale;
  }

  getLocale = (): string => {
    return this.locale;
  };

  setLocale = (locale: ConfiguredLocale): void => {
    this.locale = locale;
  };
}
