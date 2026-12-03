import { useSyncExternalStore } from 'react';
import { getLiveSwitch } from '../utils/liveSwitch';

const noopUnsubscribe = () => undefined;
const subscribeLiveSwitch = (listener: () => void): (() => void) =>
  getLiveSwitch()?.u?.(listener) ?? noopUnsubscribe;
const getLiveSwitchVersion = (): number => getLiveSwitch()?.v?.() ?? 0;
const getServerLiveSwitchVersion = (): number => 0;

export function useLiveSwitchVersion(): number {
  return useSyncExternalStore(
    subscribeLiveSwitch,
    getLiveSwitchVersion,
    getServerLiveSwitchVersion
  );
}
