import type { GTSegmentProps as ClientGTSegmentProps, Tx } from 'gt-react';
import { ReactNode } from 'react';

export type GTProviderProps = {
  children?: ReactNode;
  /**
   * Send client components none of the locale's translations, so `<GTSegment>`s send each part of the app its own; server components read every translation either way.
   * With `experimentalSplitTranslations: 'segments'`, provide a single direct `<GTSegment experimentalScope="root">` child to send the remaining translations.
   * @default false
   */
  disableProviderStreaming?: boolean;
};

export type ManualGTSegmentProps = Omit<ClientGTSegmentProps, 'locale'> & {
  experimentalScope?: never;
};

export type GTSegmentProps =
  | ManualGTSegmentProps
  | {
      children?: ReactNode;
      /** With experimentalSplitTranslations set to 'segments', send this server page or layout's translations, or the root provider's remaining translations. */
      experimentalScope: 'route' | 'root';
      translations?: never;
    };

export type TxProps = Parameters<typeof Tx>[0];
