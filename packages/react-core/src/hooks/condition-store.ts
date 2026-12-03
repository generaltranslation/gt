import { useSyncExternalStore } from 'react';
import type { ReadonlyConditionStoreInterface } from 'gt-i18n/internal';
import { getReadonlyConditionStore } from '../condition-store/singleton-operations';
import { useGTContext } from '../context/context';

const noopUnsubscribe = () => undefined;
const noopSubscribe = () => noopUnsubscribe;

function subscribeConditionStore(listener: () => void): () => void {
  return getReadonlyConditionStore().subscribe?.(listener) ?? noopUnsubscribe;
}

const readLocale = (store: ReadonlyConditionStoreInterface) =>
  store.getLocale();
const readRegion = (store: ReadonlyConditionStoreInterface) =>
  store.getRegion();
const readEnableI18n = (store: ReadonlyConditionStoreInterface) =>
  store.getEnableI18n();

function useConditionStoreValue<T>(
  hasContext: boolean,
  contextValue: T | undefined,
  read: (store: ReadonlyConditionStoreInterface) => T
): T {
  const subscribe = hasContext ? noopSubscribe : subscribeConditionStore;
  const getSnapshot = () =>
    hasContext ? (contextValue as T) : read(getReadonlyConditionStore());
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Returns the current locale.
 */
export function useLocale(): string {
  const context = useGTContext();
  return useConditionStoreValue(
    context !== undefined,
    context?.locale,
    readLocale
  );
}

/**
 * Returns the current region, or undefined if no region is set.
 */
export function useRegion(): string | undefined {
  const context = useGTContext();
  return useConditionStoreValue(
    context !== undefined,
    context?.region,
    readRegion
  );
}

/**
 * Returns the current enableI18n flag.
 */
export function useEnableI18n(): boolean {
  const context = useGTContext();
  return useConditionStoreValue(
    context !== undefined,
    context?.enableI18n,
    readEnableI18n
  );
}

export function useSetLocale(): (locale: string) => void {
  const context = useGTContext();
  return context ? context.setLocale : getReadonlyConditionStore().setLocale;
}

export function useSetRegion(): (region: string | undefined) => void {
  const context = useGTContext();
  return context ? context.setRegion : getReadonlyConditionStore().setRegion;
}

export function useSetEnableI18n(): (enabled: boolean) => void {
  const context = useGTContext();
  return context
    ? context.setEnableI18n
    : getReadonlyConditionStore().setEnableI18n;
}
