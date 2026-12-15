import type { GTSegmentProps as ClientGTSegmentProps, Tx } from 'gt-react';
import { ReactNode } from 'react';

export type GTProviderProps = {
  children?: ReactNode;
  /**
   * Send client components none of the locale's translations, so `<GTSegment>`s send each part of the app its own; server components read every translation either way.
   * @default false
   */
  disableProviderStreaming?: boolean;
};

export type GTSegmentProps = Omit<ClientGTSegmentProps, 'locale'>;

export type ServerGTSegmentProps =
  | (GTSegmentProps & { experimentalScope?: never })
  | {
      children?: ReactNode;
      translations?: never;
      /** Opt in to build-time catalogs in a server component under GTProvider with disableProviderStreaming. */
      experimentalScope: 'root' | 'route';
    };

export type TxProps = Parameters<typeof Tx>[0];
