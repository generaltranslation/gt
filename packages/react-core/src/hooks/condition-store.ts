import { getReadonlyConditionStore } from '../condition-store/singleton-operations';
import { useGTContext } from '../context/context';

/**
 * Returns the current locale.
 */
export function useLocale(): string {
  const context = useGTContext();
  return context ? context.locale : getReadonlyConditionStore().getLocale();
}

export function useSetLocale(): (locale: string) => void {
  const context = useGTContext();
  return context ? context.setLocale : getReadonlyConditionStore().setLocale;
}
