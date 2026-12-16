import type {
  BaseParsingFlags,
  ResolvedGTParsingFlags,
} from '../types/parsing.js';

/** Default parsing flags for GT files */
export const GT_PARSING_FLAGS_DEFAULT: ResolvedGTParsingFlags = {
  autoderive: false,
  includeSourceCodeContext: false,
  enableAutoJsxInjection: false,
};

/**
 * Default parsing flags for all files
 */
export const BASE_PARSING_FLAGS_DEFAULT: BaseParsingFlags = {};

export const DEFAULT_SRC_PATTERNS = [
  'src/**/*.{js,jsx,ts,tsx}',
  'app/**/*.{js,jsx,ts,tsx}',
  'pages/**/*.{js,jsx,ts,tsx}',
  'components/**/*.{js,jsx,ts,tsx}',
];

export const DEFAULT_CONDITION_NAMES = [
  'development',
  'browser',
  'module',
  'import',
  'require',
  'default',
];
