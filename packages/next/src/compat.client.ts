'use client';

// The dictionary (key-based) API for the browser. Initializes GT like the
// root entry it extends.
import { initializeGTClient } from './setup/initGT.client';
initializeGTClient();

export { GTProvider, type GTProviderProps } from 'gt-react/compat';

export type { WithGTServerSideProps, WithGTStaticProps } from './compat/pages';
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
