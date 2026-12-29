import { useCallback } from 'react';
import { getConditionStore } from '../condition-store/singleton-operations';
import { useGTContext } from '../context/context';
import { getI18nConfig } from '../setup/i18nConfig';

/**
 * Returns the current locale.
 */
export function useLocale(): string {
  const context = useGTContext();
  return context ? context.locale : getConditionStore().getLocale();
}

export function useSetLocale(): (locale: string) => void {
  const context = useGTContext();
  const conditionStore = context ? undefined : getConditionStore();
  const setStoreLocale = useCallback(
    (locale: string) =>
      conditionStore?.setLocale(getI18nConfig().resolveSupportedLocale(locale)),
    [conditionStore]
  );
  return context ? context.setLocale : setStoreLocale;
}
