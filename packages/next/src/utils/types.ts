import type { GTSegmentProps as ClientGTSegmentProps } from 'gt-react';
import { ReactNode } from 'react';

export type GTProviderProps = {
  children?: ReactNode;
  /**
   * Send client components none of the locale's hash-keyed translations, so `<GTSegment>`s send each part of the app its own; dictionaries are still sent, and server components read every translation either way.
   * @default false
   */
  disableProviderStreaming?: boolean;
};

export type GTSegmentProps = Omit<ClientGTSegmentProps, 'locale'>;

export type TxProps = Record<string, ReactNode> & {
  children: ReactNode;
  context?: string;
  maxChars?: number;
  locale?: string;
};
