import type { ReadonlyConditionStoreInterface as ReadonlyConditionStoreContract } from '../i18n-cache/types';
import type { LocaleCandidates } from '../i18n-config/I18nConfig';
import { getI18nConfig } from '../i18n-config/singleton-operations';

export type ReadonlyConditionStoreParams = {
  locale: LocaleCandidates;
};

export class ReadonlyConditionStore implements ReadonlyConditionStoreContract {
  protected locale: string;

  constructor({ locale }: ReadonlyConditionStoreParams) {
    this.locale = getI18nConfig().resolveSupportedLocale(locale);
  }

  getLocale = (): string => {
    return this.locale;
  };

  // --- no-op methods --- //

  setLocale = (_locale: LocaleCandidates): void => {};
}
