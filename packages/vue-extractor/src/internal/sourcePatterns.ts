/** Conventional source directories searched by default for Vue applications. */
export const DEFAULT_VUE_SOURCE_DIRECTORIES = [
  'src',
  'app',
  'pages',
  'components',
  'composables',
  'layers',
  'layouts',
  'middleware',
  'modules',
  'plugins',
  'server',
  'shared',
  'stores',
  'utils',
  'views',
] as const;

const directories = DEFAULT_VUE_SOURCE_DIRECTORIES.join(',');

export const DEFAULT_VUE_MODULE_PATTERNS = [
  `{${directories}}/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}`,
] as const;

export const DEFAULT_VUE_SOURCE_PATTERNS = [
  '*.vue',
  `{${directories}}/**/*.vue`,
  ...DEFAULT_VUE_MODULE_PATTERNS,
] as const;
