import type { ConditionStoreInterface } from '../i18n-cache/types';
import type { LocaleCandidates } from '../i18n-config/I18nConfig';
import { getI18nConfig } from '../i18n-config/singleton-operations';

export type ConditionStoreParams = {
  locale: LocaleCandidates;
};

/** A condition store that keeps the locale in memory. */
export class ConditionStore implements ConditionStoreInterface {
  protected locale: string;

  constructor({ locale }: ConditionStoreParams) {
    this.locale = getI18nConfig().resolveSupportedLocale(locale);
  }

  getLocale = (): string => {
    return this.locale;
  };

  setLocale = (locale: LocaleCandidates): void => {
    this.locale = getI18nConfig().resolveSupportedLocale(locale);
  };
}
