import {
  tellListeners,
  type WritableConditionStoreInterface,
} from 'gt-i18n/internal';
import {
  useContext,
  useEffect,
  useInsertionEffect,
  useRef,
  useState,
} from 'react';
import type { Conditions } from '../condition-store/conditionStorage';
import {
  getReadonlyConditionStore,
  isReadonlyConditionStoreInitialized,
  setReadonlyConditionStore,
} from '../condition-store/singleton-operations';
import { getGTContext } from './context';

/**
 * For a provider that a server gave its conditions: registers them as the
 * condition store while it is mounted, so code outside components reads what
 * is on the page and hears when the server changes it. A provider inside
 * another renders for its own components only.
 */
export function useProvidedConditionStore(
  provided: Conditions &
    Pick<
      WritableConditionStoreInterface,
      'setLocale' | 'setRegion' | 'setEnableI18n'
    >,
  enabled: boolean
): void {
  const nested = useContext(getGTContext()) !== undefined;
  const registers = enabled && !nested;
  const latest = useRef(provided);
  const told = useRef(provided);
  const [conditionStore] = useState<WritableConditionStoreInterface>(() => ({
    reloadsToChange: true,
    getLocale: () => latest.current.locale,
    getRegion: () => latest.current.region,
    getEnableI18n: () => latest.current.enableI18n,
    setLocale: (locale) => latest.current.setLocale(locale),
    setRegion: (region) => latest.current.setRegion(region),
    setEnableI18n: (enableI18n) => latest.current.setEnableI18n(enableI18n),
  }));
  // An insertion effect runs before any effect of the components below, which can read the store.
  useInsertionEffect(() => {
    latest.current = provided;
  });
  useInsertionEffect(() => {
    if (!registers) return;
    const before = isReadonlyConditionStoreInitialized()
      ? getReadonlyConditionStore()
      : undefined;
    setReadonlyConditionStore(conditionStore);
    return () => {
      // A setup that ran since has its own store, which stays.
      if (before && getReadonlyConditionStore() === conditionStore) {
        setReadonlyConditionStore(before);
      }
    };
  }, [registers, conditionStore]);
  // A listener may render, which React allows only once the commit is over.
  useEffect(() => {
    const before = told.current;
    told.current = provided;
    if (
      registers &&
      (before.locale !== provided.locale ||
        before.region !== provided.region ||
        before.enableI18n !== provided.enableI18n)
    ) {
      tellListeners(provided.locale);
    }
  });
}
