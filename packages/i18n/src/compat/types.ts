import type { StringFormat } from '@generaltranslation/format';
import type {
  TranslationMetadata,
  TranslationVariables,
} from '../translation-functions/types/options';

export type DictionaryEntryOptions = TranslationVariables &
  Pick<TranslationMetadata, '$context' | '$format' | '$maxChars'>;

export type DictionaryLookupOptions = DictionaryEntryOptions & {
  $format: StringFormat;
};

export type DictionaryLeaf =
  | string
  | [string]
  | [string, DictionaryEntryOptions];

export type Dictionary = {
  [key: string]: DictionaryValue;
};

export type DictionaryValue = DictionaryLeaf | Dictionary;

export type DictionaryEntry = {
  entry: string;
  options: DictionaryEntryOptions;
};

export type DictionaryObject = DictionaryValue;

export type DictionaryPath = string;

export type DictionaryKey = DictionaryPath;

export type DictionaryLoader = (
  /** Target locale code requested by the plugin. */
  locale: string
) => Promise<Dictionary>;

export type DictionaryConfig = {
  /**
   * Source dictionary for the default locale. Required whenever loadDictionary is provided.
   * @defaultValue {}
   */
  dictionary?: Dictionary;
  /**
   * Async loader returning a translated dictionary for non-default locales.
   * @defaultValue () => Promise.resolve({})
   */
  loadDictionary?: DictionaryLoader;
};

export type DictionaryObjectTranslation =
  | string
  | {
      [key: string]: DictionaryObjectTranslation;
    };

/** Looks up a dictionary leaf or a nested subtree. */
export type TFunctionType = ((
  /** Dot-separated key of the dictionary entry. */
  id: string,
  /** Interpolation variables that override defaults on the source leaf. */
  options?: TranslationVariables
) => string) & {
  obj: (
    /** Dot-separated key of the leaf or nested subtree. */
    id: string
  ) => DictionaryObjectTranslation;
};
