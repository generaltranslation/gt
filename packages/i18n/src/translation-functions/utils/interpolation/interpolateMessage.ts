import {
  TranslationOptions,
  NormalizedLookupOptions,
} from '../../types/options';
import { interpolateIcuMessage } from './interpolateIcuMessage';
import { interpolateStringMessage } from './interpolateStringMessage';
import type { StringFormat } from '@generaltranslation/format/types';
import type { I18nConfig } from '../../../i18n-config/I18nConfig';

/**
 * Options for string interpolation
 * @internal
 */
export type InterpolationOptions = NormalizedLookupOptions<StringFormat>;

/**
 * Interpolation router function for all {@link StringFormat} types
 */
export function interpolateMessage({
  source,
  target,
  options,
  sourceLocale,
  i18nConfig,
}: {
  source: string;
  target?: string;
  options: InterpolationOptions;
  sourceLocale?: string;
  /** The config whose locale aliases ICU formatting uses; defaults to the active one. */
  i18nConfig?: I18nConfig;
}): string {
  // Format translation
  if (target != null) {
    return routeInterpolation(
      target,
      {
        $_fallback: source,
        ...options,
      },
      i18nConfig
    );
  }

  // Format source
  // Missing translations format the source with the source locale, not the target locale.
  // TODO: Consider formatting dates, numbers, etc. with the target locale while keeping plurals in the source locale.
  return routeInterpolation(
    source,
    getSourceOptions(options, sourceLocale),
    i18nConfig
  );
}

// ----- HELPERS ----- //

/**
 * Route to appropriate formatting function
 */
function routeInterpolation(
  content: string,
  options: TranslationOptions,
  i18nConfig?: I18nConfig
): string {
  switch (options.$format ?? 'STRING') {
    case 'ICU':
      return interpolateIcuMessage(content, options, i18nConfig);
    case 'I18NEXT':
    case 'STRING':
      return interpolateStringMessage(content, options);
    default:
      // e.g. $format: 'NONE'
      return content;
  }
}

function getSourceOptions(
  options: InterpolationOptions,
  sourceLocale?: string
): InterpolationOptions {
  if (!sourceLocale) return options;
  return {
    ...options,
    $locale: sourceLocale,
  };
}
