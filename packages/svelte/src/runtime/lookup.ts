import type { JsxChildren } from '@generaltranslation/format';
import { getI18nConfig } from 'gt-i18n/internal';
import type { LookupOptions } from 'gt-i18n/internal';
import { requestMissingTranslation } from './devHotReload.js';
import type { GTState } from './state.svelte.js';

/** Static `<T>` props forwarded to translation lookups. */
export type TranslationProps = {
  _hash: string;
  context?: string;
  id?: string;
  maxChars?: number;
  requiresReview?: boolean;
  /** The serialized children, which the preprocessor passes in development. */
  _source?: JsxChildren;
};

/** Whether content in this locale is translated rather than shown as source. */
export function requiresTranslation(locale: string): boolean {
  return locale !== getI18nConfig().getDefaultLocale();
}

/** Looks up a `<T>` translation by its precomputed hash. */
export function lookupJsxTranslation(
  state: GTState,
  props: TranslationProps
): JsxChildren | undefined {
  const { locale } = state;
  if (!requiresTranslation(locale)) return undefined;

  const options: LookupOptions = {
    $format: 'JSX',
    $_hash: props._hash,
    ...(props.context && { $context: props.context }),
    ...(props.id && { $id: props.id }),
    ...(props.maxChars != null && { $maxChars: props.maxChars }),
    ...(props.requiresReview === true && { $requiresReview: true }),
  };
  const translation = state.lookupTranslation(locale, null, options);
  if (
    process.env.NODE_ENV !== 'production' &&
    translation == null &&
    props._source !== undefined
  ) {
    requestMissingTranslation(state, locale, props._source, options);
  }
  return (translation ?? undefined) as JsxChildren | undefined;
}
