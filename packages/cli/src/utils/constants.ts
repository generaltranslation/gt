import { hashStringSync } from './hash.js';

export const REACT_QUICKSTART_URL =
  'https://generaltranslation.com/docs/react/react-quickstart';
export const NEXT_APP_QUICKSTART_URL =
  'https://generaltranslation.com/docs/react/nextjs-quickstart';
export const NEXT_PAGES_QUICKSTART_URL =
  'https://generaltranslation.com/docs/react/nextjs-pages-router-quickstart';
export const REACT_SPA_QUICKSTART_URL =
  'https://generaltranslation.com/docs/react/react-spa-quickstart';

export const GT_CONFIG_SCHEMA_URL = 'https://assets.gtx.dev/config-schema.json';

export const TEMPLATE_FILE_NAME = '__INTERNAL_GT_TEMPLATE_NAME__';
export const TEMPLATE_FILE_ID = hashStringSync(TEMPLATE_FILE_NAME);

export const DEFAULT_GIT_REMOTE_NAME = 'origin';

export const DEFAULT_TIMEOUT_SECONDS = 900;

// Number of source code lines to capture above and below a translation site
export const SURROUNDING_LINE_COUNT = 5;

// Default translations directory paths
export const DEFAULT_TRANSLATIONS_DIR = './public/_gt';
export const DEFAULT_VITE_TRANSLATIONS_DIR = './src/_gt';
export const DEFAULT_REACT_ROUTER_TRANSLATIONS_DIR = './app/_gt';

/**
 * The language the CLI names locales in: in its own prompts, which are in
 * English, and in `{localeName}` and the other name placeholders of file
 * transforms, whose values users match against. It is not a fallback for the
 * locale of a project.
 */
export const LOCALE_NAME_LANGUAGE = 'en';
