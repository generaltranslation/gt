import type { GTSegmentProps as ClientGTSegmentProps, Tx } from 'gt-react';
import { ReactNode } from 'react';

export type GTProviderProps = {
  children?: ReactNode;
  /**
   * Whether to send client components the locale's translations. With `false`, `<GTSegment>`s send each part of the app its own; server components read every translation either way.
   * @default true
   */
  clientTranslations?: boolean;
};

export type GTSegmentProps = Omit<ClientGTSegmentProps, 'locale'>;

export type TxProps = Parameters<typeof Tx>[0];
