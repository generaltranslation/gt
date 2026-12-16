import type {
  TranslationMetadata,
  TranslationVariables,
} from '../translation-functions/types/options';

/**
 * Valid types for messages that can be registered.
 * msg('Hello, World!')
 * msg(['Hello, World!', 'Welcome, {user}!'])
 */
export type RegisterableMessages = string | string[] | readonly string[];

/**
 * User-provided options accepted by t().
 *
 * interp vars + $context, $id, $format, $locale, $_hash, $maxChars
 */
export type GTTranslationOptions = TranslationVariables &
  Pick<
    TranslationMetadata,
    | '$context'
    | '$id'
    | '$format'
    | '$locale'
    | '$_hash'
    | '$maxChars'
    | '$requiresReview'
  >;

/**
 * Options for string registration
 * Used by the msg() function
 */
export type EncodedTranslationOptions = GTTranslationOptions & {
  $_hash: string;
  $_source: string;
};

/** The translation function returned by useGT(). */
export type GTFunctionType = (
  /** Static source string or ICU message to translate. */
  message: string,
  /** Interpolation values and translation metadata.
   * @defaultValue {}
   */
  options?: GTTranslationOptions
) => string;

/** The resolver returned by useMessages(). */
export type MFunctionType = <T extends string | null | undefined>(
  /** Encoded string returned by msg(), plain string, or nullish value. */
  encodedMsg: T,
  /** Fallback interpolation values and metadata when encodedMsg has no encoded options.
   * @defaultValue {}
   */
  options?: GTTranslationOptions
) => T extends string ? string : T;
