/**
 * This file serves as an entrypoint for programmatically invoking CLI commands.
 * Import from 'gt/functions' to access these APIs.
 */

import type { getValidateJson as validate } from './translation/validate.js';

export {
  extract,
  type ExtractOptions,
  type ExtractedEntry,
} from './extraction/extract.js';

// Loading the command eagerly initializes the CLI logger even for read-only extraction.
export const getValidateJson: typeof validate = async (...args) => {
  const { getValidateJson } = await import('./translation/validate.js');
  return getValidateJson(...args);
};
export type {
  ValidationResult,
  ValidationMessage,
  ValidationLevel,
} from './translation/validate.js';
export {
  Libraries,
  GT_LIBRARIES,
  INLINE_LIBRARIES,
  REACT_LIBRARIES,
  GT_LIBRARIES_UPSTREAM,
} from './types/libraries.js';
export type {
  GTLibrary,
  InlineLibrary,
  ReactLibrary,
} from './types/libraries.js';
