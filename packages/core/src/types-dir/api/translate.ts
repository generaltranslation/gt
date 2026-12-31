import type { ErrorCode } from '@generaltranslation/api';
import type { ContentFor, DataFormat } from '@generaltranslation/format';

/**
 * TypedResult is a union type that represents the different types of translations that can be returned.
 */
// TODO: omit the t property (tag name) from translated JSX elements
type TypedResult = {
  [Format in DataFormat]: {
    translation: ContentFor<Format>;
    dataFormat: Format;
  };
}[DataFormat];

/**
 * A translation that failed. `code` is the API's error code; new codes may appear.
 */
export type TranslationError = {
  /** Discriminant indicating the translation failed. */
  success: false;
  /** Human-readable error message explaining why translation failed. */
  error: string;
  /** Machine-readable API error code, open to future server error codes. */
  code: ErrorCode | (string & {});
};

/**
 * RequestSuccess is a type that represents a successful translation request.
 */
type RequestSuccess = TypedResult & {
  success: true;
  locale: string;
};

export type TranslationResult = RequestSuccess | TranslationError;
