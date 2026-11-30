import { getGlobalTranslationState, type TranslationState } from './state';
import { NormalizedLookupOptions, LookupOptionsFor } from '../types/options';
import { interpolateMessage } from '../utils/interpolation/interpolateMessage';
import type {
  DataFormat,
  JsxChildren,
  StringContent,
  StringFormat,
} from '@generaltranslation/format/types';

// ----- JSX TRANSLATION FUNCTIONS ----- //

/**
 * Just do a simple lookup of the translation
 */
export function resolveJsx(
  locale: string,
  content: JsxChildren,
  options: LookupOptionsFor<'JSX'> = {},
  { i18nCache }: TranslationState = getGlobalTranslationState()
): JsxChildren | undefined {
  const lookupOptions = createLookupOptions(locale, options, 'JSX');
  const translation = i18nCache.lookupTranslation(
    lookupOptions.$locale,
    content,
    lookupOptions
  );
  return translation;
}

/**
 * Lookup translation, fallback to source
 */
export function resolveJsxWithFallback(
  locale: string,
  content: JsxChildren,
  options: LookupOptionsFor<'JSX'> = {},
  state: TranslationState = getGlobalTranslationState()
): JsxChildren {
  const translation = resolveJsx(locale, content, options, state);
  return translation ?? content;
}

/**
 * Lookup translation
 * fallback to runtime translate
 * Fallback to source
 */
export async function resolveJsxWithRuntimeFallback(
  locale: string,
  content: JsxChildren,
  options: LookupOptionsFor<'JSX'> = {},
  { i18nCache }: TranslationState = getGlobalTranslationState()
): Promise<JsxChildren> {
  const lookupOptions = createLookupOptions(locale, options, 'JSX');
  const translation = await i18nCache.lookupTranslationWithFallback(
    lookupOptions.$locale,
    content,
    lookupOptions
  );
  return translation ?? content;
}

// ----- STRING CONTENT TRANSLATION FUNCTIONS ----- //

/**
 * Just do a simple lookup of the translation
 * And interpolate
 */
export function resolveStringContent(
  locale: string,
  content: StringContent,
  options: LookupOptionsFor<StringFormat> = {},
  { i18nCache, i18nConfig }: TranslationState = getGlobalTranslationState()
): StringContent | undefined {
  const lookupOptions = createLookupOptions(locale, options, 'STRING');
  const translation = i18nCache.lookupTranslation(
    lookupOptions.$locale,
    content,
    lookupOptions
  );
  if (translation == null) return undefined;
  return interpolateMessage({
    source: content,
    target: translation,
    options: lookupOptions,
    sourceLocale: i18nConfig.getDefaultLocale(),
    i18nConfig,
  });
}

/**
 * Lookup translation, fallback to source
 */
export function resolveStringContentWithFallback(
  locale: string,
  content: StringContent,
  options: LookupOptionsFor<StringFormat> = {},
  { i18nCache, i18nConfig }: TranslationState = getGlobalTranslationState()
): StringContent {
  const lookupOptions = createLookupOptions(locale, options, 'STRING');
  const translation = i18nCache.lookupTranslation(
    lookupOptions.$locale,
    content,
    lookupOptions
  );
  return interpolateMessage({
    source: content,
    target: translation,
    options: lookupOptions,
    sourceLocale: i18nConfig.getDefaultLocale(),
    i18nConfig,
  });
}

/**
 * Lookup translation
 * fallback to runtime translate
 * Fallback to source
 */
export async function resolveStringContentWithRuntimeFallback(
  locale: string,
  content: StringContent,
  options: LookupOptionsFor<StringFormat> = {},
  { i18nCache, i18nConfig }: TranslationState = getGlobalTranslationState()
): Promise<StringContent> {
  const lookupOptions = createLookupOptions(locale, options, 'STRING');
  const translation = await i18nCache.lookupTranslationWithFallback(
    lookupOptions.$locale,
    content,
    lookupOptions
  );
  return interpolateMessage({
    source: content,
    target: translation,
    options: lookupOptions,
    sourceLocale: i18nConfig.getDefaultLocale(),
    i18nConfig,
  });
}

/**
 * Lookup translation, fallback to runtime translate, without interpolating.
 * For prefetch calls whose result is discarded — variable values only exist
 * at the render-time call site, so interpolating here would fail for any
 * message with placeholders.
 */
export async function prefetchStringContentWithRuntimeFallback(
  locale: string,
  content: StringContent,
  options: LookupOptionsFor<StringFormat> = {},
  { i18nCache }: TranslationState = getGlobalTranslationState()
): Promise<void> {
  const lookupOptions = createLookupOptions(locale, options, 'STRING');
  await i18nCache.lookupTranslationWithFallback(
    lookupOptions.$locale,
    content,
    lookupOptions
  );
}

/**
 * Add the default format to caller-provided lookup options.
 */
export function createLookupOptions<T extends DataFormat>(
  locale: string,
  options: LookupOptionsFor<T>,
  defaultFormat: T
): NormalizedLookupOptions<T> {
  return {
    ...options,
    $format: (options.$format ?? defaultFormat) as T,
    $locale: locale,
  };
}
