import { useSyncExternalStore } from 'react';
import { getReadonlyConditionStore } from '@generaltranslation/react-core/pure';
import {
  GTProvider as ReactGTProvider,
  type SharedGTProviderProps,
} from 'gt-react';
import { getClientReload } from '../setup/initializeGT.client';

type LiveSwitchRuntime = {
  u?: (listener: () => void) => () => void;
  v?: () => number;
  l?: () => string | undefined;
  g?: () => boolean | undefined;
};

const subscribeToNothing = () => () => undefined;
const zeroVersion = () => 0;

export function hasLiveSwitchRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as { __gtLive?: LiveSwitchRuntime }).__gtLive?.u ===
      'function'
  );
}

export function useLiveProviderConditions<
  Props extends {
    locale: string;
    region?: string;
    enableI18n?: boolean;
  },
>(props: Props): Props {
  const live =
    typeof window !== 'undefined'
      ? (window as { __gtLive?: LiveSwitchRuntime }).__gtLive
      : undefined;
  const version = useSyncExternalStore(
    live?.u ?? subscribeToNothing,
    live?.v ?? zeroVersion,
    zeroVersion
  );
  if (version === 0) return props;
  let store: ReturnType<typeof getReadonlyConditionStore> | undefined;
  try {
    store = getReadonlyConditionStore();
  } catch {
    store = undefined;
  }
  return {
    ...props,
    locale: live?.l?.() ?? store?.getLocale() ?? props.locale,
    region: store ? store.getRegion() : props.region,
    enableI18n: live?.g?.() ?? store?.getEnableI18n() ?? props.enableI18n,
  };
}

function LiveGTProvider(props: SharedGTProviderProps) {
  return (
    <ReactGTProvider
      {...useLiveProviderConditions(props)}
      _reload={getClientReload()}
    />
  );
}

export function GTProvider(props: SharedGTProviderProps) {
  if (hasLiveSwitchRuntime()) {
    return <LiveGTProvider {...props} />;
  }
  return <ReactGTProvider {...props} _reload={getClientReload()} />;
}
