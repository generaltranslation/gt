import { getConditionStore } from '../condition-store/singleton-operations';
import { useGTContext } from '../context/context';

/**
 * Returns the current locale.
 */
export function useLocale(): string {
  const context = useGTContext();
  return context ? context.locale : getConditionStore().getLocale();
}

export function useSetLocale(): (locale: string) => void {
  const context = useGTContext();
  return context ? context.setLocale : getConditionStore().setLocale;
}
