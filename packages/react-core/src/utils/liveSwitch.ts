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

export function getLiveSwitch(): LiveSwitchRuntime | undefined {
  return typeof window !== 'undefined'
    ? (window as { __gtLive?: LiveSwitchRuntime }).__gtLive
    : undefined;
}
