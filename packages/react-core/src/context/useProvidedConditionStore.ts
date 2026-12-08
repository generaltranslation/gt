import {
  tellListeners,
  type ReadonlyConditionStoreInterface,
  type WritableConditionStoreInterface,
} from 'gt-i18n/internal';
import { useContext, useEffect, useRef, useState } from 'react';
import type { Conditions } from '../condition-store/StoredConditionStore';
import {
  getReadonlyConditionStore,
  isReadonlyConditionStoreInitialized,
  setReadonlyConditionStore,
} from '../condition-store/singleton-operations';
import { getGTContext } from './context';
import { useEffectBeforeChildren } from './InternalGTProvider';

// The stores of the providers that are mounted, and what the listeners last heard from one. The store of a setup tells them itself.
const providedStores = new WeakSet<ReadonlyConditionStoreInterface>();
let heard: string | undefined;

const conditionsOf = (conditionStore: ReadonlyConditionStoreInterface) =>
  [
    conditionStore.getLocale(),
    conditionStore.getRegion(),
    conditionStore.getEnableI18n(),
  ].join();

/** Tells the listeners when the store answers otherwise than they last heard: after a server's change, and when a provider takes the store over or gives it back. */
function tellOfChange(): void {
  const conditionStore = getReadonlyConditionStore();
  const conditions = conditionsOf(conditionStore);
  if (heard !== undefined && heard !== conditions) {
    tellListeners(conditionStore.getLocale());
  }
  heard = providedStores.has(conditionStore) ? conditions : undefined;
}

/**
 * For a provider that a server gave its conditions: registers them as the
 * condition store while it is mounted, so code outside components reads what
 * is on the page and hears when it changes. A provider inside another renders
 * for its own components only.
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
  const [conditionStore] = useState<WritableConditionStoreInterface>(() => ({
    changesExternally: true,
    getLocale: () => latest.current.locale,
    getRegion: () => latest.current.region,
    getEnableI18n: () => latest.current.enableI18n,
    setLocale: (locale) => latest.current.setLocale(locale),
    setRegion: (region) => latest.current.setRegion(region),
    setEnableI18n: (enableI18n) => latest.current.setEnableI18n(enableI18n),
  }));
  useEffectBeforeChildren(() => {
    latest.current = provided;
  });
  useEffectBeforeChildren(() => {
    if (!registers) return;
    const before = isReadonlyConditionStoreInitialized()
      ? getReadonlyConditionStore()
      : undefined;
    heard = before && (heard ?? conditionsOf(before));
    providedStores.add(conditionStore);
    setReadonlyConditionStore(conditionStore);
    return () => {
      providedStores.delete(conditionStore);
      // A setup that ran since has its own store, which stays.
      if (before && getReadonlyConditionStore() === conditionStore) {
        setReadonlyConditionStore(before);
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
