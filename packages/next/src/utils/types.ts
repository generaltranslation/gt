import { ReactNode } from 'react';

export type GTProviderProps = {
  children?: ReactNode;
  /** Skip streaming the full translation catalog to client components. Dictionaries are still sent. */
  disableProviderStreaming?: boolean;
};

export type TxProps = Record<string, ReactNode> & {
  children: ReactNode;
  context?: string;
  maxChars?: number;
  locale?: string;
};
