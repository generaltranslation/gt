import type { ConditionStoreInterface } from '../i18n-cache/types';

export type ConditionStoreParams = {
  locale: string;
};

/** A condition store that keeps the locale in memory. */
export class ConditionStore implements ConditionStoreInterface {
  protected locale: string;

  constructor({ locale }: ConditionStoreParams) {
    this.locale = locale;
  }

  getLocale = (): string => {
    return this.locale;
  };

  setLocale = (locale: string): void => {
    this.locale = locale;
  };
}
