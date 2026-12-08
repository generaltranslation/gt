// The dictionary (key-based) API for React Server Components. Initializes GT
// like the root entry it extends.
import { initializeGTServer } from './setup/initGT.server';
initializeGTServer();

export { GTProvider } from './compat/GTProvider';
export type { GTProviderProps } from './utils/types';
export type { WithGTServerSideProps, WithGTStaticProps } from './compat/pages';

export { useTranslations } from './compat/getTranslations';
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
