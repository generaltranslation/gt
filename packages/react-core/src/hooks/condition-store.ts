import { useSyncExternalStore } from 'react';
import { getReadonlyConditionStore } from '../condition-store/singleton-operations';
import { useGTContext } from '../context/context';

export type LiveSwitchRuntime = {
  s?: (locale: string) => Promise<void>;
  e?: (enabled: boolean) => Promise<void>;
  r?: (state: {
    locale: string;
    region?: string | undefined;
    enableI18n: boolean;
  }) => Promise<unknown> | void;
  u?: (listener: () => void) => () => void;
  v?: () => number;
  l?: () => string | undefined;
  g?: () => boolean | undefined;
  c?: () => string;
};

const noop = () => () => undefined;
const zero = () => 0;

export function getLiveSwitch(): LiveSwitchRuntime | undefined {
  return typeof window !== 'undefined'
    ? (window as { __gtLive?: LiveSwitchRuntime }).__gtLive
    : undefined;
}

function useLiveSwitch(): void {
  const live = getLiveSwitch();
  useSyncExternalStore(live?.u ?? noop, live?.v ?? zero, zero);
}

/**
 * Returns the current locale.
 */
export function useLocale(): string {
  const context = useGTContext();
  useLiveSwitch();
  return context ? context.locale : getReadonlyConditionStore().getLocale();
}

/**
 * Returns the current region, or undefined if no region is set.
 */
export function useRegion(): string | undefined {
  const context = useGTContext();
  useLiveSwitch();
  return context ? context.region : getReadonlyConditionStore().getRegion();
}

/**
 * Returns the current enableI18n flag.
 */
export function useEnableI18n(): boolean {
  const context = useGTContext();
  useLiveSwitch();
  return context
    ? context.enableI18n
    : getReadonlyConditionStore().getEnableI18n();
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
