import type { NormalizedLookupOptions } from '../translation-functions/types/options';
import {
  getI18nConfig,
  isI18nConfigInitialized,
} from '../i18n-config/singleton-operations';
import { formatCutoff } from './formatCutoff';
import { interpolateIcuMessage } from './interpolateIcuMessage';
import type { StringFormat } from '@generaltranslation/format';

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
}: {
  source: string;
  target?: string;
  options: InterpolationOptions;
  sourceLocale?: string;
}): string {
  // Format translation
  if (target != null) {
    const sourceOptions = getSourceOptions(options, sourceLocale);
    // The default locale's entry is its own source: a retry would fail alike.
    const fallback =
      target === source && options.$locale === sourceOptions.$locale
        ? undefined
        : (targetLocale: string) =>
            // The same variable is often missing from both: keep the reader's language.
            routeInterpolation(
              source,
              sourceOptions,
              () => formatCutoff(target, options.$maxChars, targetLocale),
              sourceOptions.$locale === options.$locale
                ? targetLocale
                : undefined
            );
    return routeInterpolation(target, options, fallback);
  }

  // Format source
  // Missing translations format the source with the source locale, not the target locale.
  // TODO: Consider formatting dates, numbers, etc. with the target locale while keeping plurals in the source locale.
  return routeInterpolation(source, getSourceOptions(options, sourceLocale));
}

// ----- HELPERS ----- //

/**
 * Route to appropriate formatting function. `locale` is the resolved code of
 * `options.$locale`, when the caller already has it.
 */
function routeInterpolation(
  content: string,
  options: InterpolationOptions,
  fallback?: (locale: string) => string,
  locale?: string
): string {
  switch (options.$format) {
    case 'ICU': {
      if (!content) return content;
      const config = isI18nConfigInitialized() ? getI18nConfig() : undefined;
      return interpolateIcuMessage(
        content,
        options,
        locale ??
          (config
            ? config.resolveCanonicalLocale(options.$locale)
            : options.$locale),
        config?.timeZone,
        fallback
      );
    }
    case 'I18NEXT':
    case 'STRING':
      if (options.$maxChars === undefined) return content;
      return formatCutoff(
        content,
        options.$maxChars,
        locale ?? resolveFormattingLocale(options.$locale)
      );
    default:
      // e.g. $format: 'NONE'
      return content;
  }
}

/** The code Intl formats `locale` in: its custom mapping's code, once GT is set up. */
function resolveFormattingLocale(locale: string): string {
  return isI18nConfigInitialized()
    ? getI18nConfig().resolveCanonicalLocale(locale)
    : locale;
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
