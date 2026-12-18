import { tellListeners, type ConditionStoreInterface } from 'gt-i18n/internal';
import { useContext, useEffect, useRef, useState } from 'react';
import type { Conditions } from '../condition-store/StoredConditionStore';
import {
  getConditionStore,
  isConditionStoreInitialized,
  setConditionStore,
} from '../condition-store/singleton-operations';
import { getGTContext } from './context';
import { useEffectBeforeChildren } from './InternalGTProvider';

// The stores of the providers that are mounted, and what the listeners last heard from one. The store of a setup tells them itself.
const providedStores = new WeakSet<ConditionStoreInterface>();
let heard: string | undefined;

/** Tells the listeners when the store answers otherwise than they last heard: after a server's change, and when a provider takes the store over or gives it back. */
function tellOfChange(): void {
  const conditionStore = getConditionStore();
  const locale = conditionStore.getLocale();
  if (heard !== undefined && heard !== locale) {
    tellListeners(locale);
  }
  heard = providedStores.has(conditionStore) ? locale : undefined;
}

/**
 * For a provider that a server gave its conditions: registers them as the
 * condition store while it is mounted, so code outside components reads what
 * is on the page and hears when it changes. A provider inside another renders
 * for its own components only.
 */
export function useProvidedConditionStore(
  provided: Conditions & Pick<ConditionStoreInterface, 'setLocale'>,
  enabled: boolean
): void {
  const nested = useContext(getGTContext()) !== undefined;
  const registers = enabled && !nested;
  const latest = useRef(provided);
  const [conditionStore] = useState<ConditionStoreInterface>(() => ({
    changesExternally: true,
    getLocale: () => latest.current.locale,
    setLocale: (locale) => latest.current.setLocale(locale),
  }));
  useEffectBeforeChildren(() => {
    latest.current = provided;
  });
  useEffectBeforeChildren(() => {
    if (!registers) return;
    const before = isConditionStoreInitialized()
      ? getConditionStore()
      : undefined;
    heard = before && (heard ?? before.getLocale());
    providedStores.add(conditionStore);
    setConditionStore(conditionStore);
    return () => {
      providedStores.delete(conditionStore);
      // A setup that ran since has its own store, which stays.
      if (before && getConditionStore() === conditionStore) {
        setConditionStore(before);
      }
    };
  }, [registers, conditionStore]);
  // A listener may render, which React allows only once the commit is over.
  useEffect(() => {
    if (!registers) return;
    tellOfChange();
    // A microtask later, so the effects StrictMode runs a second time find the store back and tell nobody.
    return () => queueMicrotask(tellOfChange);
  });
}
