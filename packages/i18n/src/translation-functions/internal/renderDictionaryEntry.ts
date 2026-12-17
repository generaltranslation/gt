import { createLookupOptions } from './helpers';
import { extractVariables } from '../../utils/extractVariables';
import { interpolateMessage } from '../utils/interpolation/interpolateMessage';
import type {
  DictionaryLookupOptions,
  TranslationVariables,
} from '../types/options';
import type { DictionaryEntry } from '../../i18n-cache/translations-manager/DictionaryCache';
import type { StringFormat } from '@generaltranslation/format/types';
import type { I18nConfig } from '../../i18n-config/I18nConfig';

export function renderDictionaryEntry({
  sourceLocale,
  targetLocale,
  sourceEntry,
  target,
  dictionaryOptions,
  options = {},
  i18nConfig,
}: {
  sourceLocale: string;
  targetLocale: string;
  sourceEntry: DictionaryEntry;
  target: string | undefined;
  dictionaryOptions: DictionaryLookupOptions;
  options?: TranslationVariables;
  i18nConfig?: I18nConfig;
}): string {
  const lookupOptions = createLookupOptions<StringFormat>(
    targetLocale,
    {
      ...dictionaryOptions,
      ...extractVariables(options),
    },
    dictionaryOptions.$format
  );

  return interpolateMessage({
    source: sourceEntry.entry,
    target,
    options: lookupOptions,
    sourceLocale,
    i18nConfig,
  });
}
