import type { Tx } from 'gt-react';
import { ReactNode } from 'react';

export type GTProviderProps = {
  children?: ReactNode;
  /**
   * Whether to send the browser the locale's translations, for the App
   * Router's `GTProvider` in a server component. Pass `false` to send none,
   * and add them for each part of the app with `<GTSegment>`. Server
   * components read every translation either way.
   * @default true
   */
  translations?: boolean;
};

export type TxProps = Parameters<typeof Tx>[0];
