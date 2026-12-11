'use client';

// The dictionary (key-based) API for the browser. Initializes GT like the
// root entry it extends.
import type {
  withGTServerSideProps as _withGTServerSideProps,
  withGTStaticProps as _withGTStaticProps,
} from './compat.types';
import { initializeGTClient } from './setup/initGT.client';
initializeGTClient();

export { GTProvider } from './compat/SeededGTProvider';
export type { GTProviderProps } from 'gt-react/compat';

export type { WithGTServerSideProps, WithGTStaticProps } from './compat/pages';
// Declared and not exported, as in the root entry.
export declare const withGTServerSideProps: typeof _withGTServerSideProps;
export declare const withGTStaticProps: typeof _withGTStaticProps;
export { useTranslations } from 'gt-react/compat';
export type {
  Dictionary,
  DictionaryEntry,
  DictionaryEntryOptions,
  DictionaryKey,
  DictionaryLeaf,
  DictionaryLoader,
  DictionaryObject,
  DictionaryObjectTranslation,
  DictionaryPath,
  DictionaryValue,
} from 'gt-i18n/internal/compat';
