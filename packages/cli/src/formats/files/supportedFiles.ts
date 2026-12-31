export const SUPPORTED_FILE_EXTENSIONS = [
  'json',
  'pot',
  'mdx',
  'md',
  'ts',
  'js',
  'yaml',
  'html',
  'txt',
  'twilioContentJson',
  'lottie',
  'dotStrings',
  'dotStringsdict',
  'androidStrings',
  'xcstrings',
  'srt',
  'resx',
  'png',
  'jpeg',
  'webp',
  'tiff',
  'bmp',
  'avif',
  'heic',
] as const;

/** The file types uploaded as image bytes and translated by the image translation agent. */
export const IMAGE_FILE_TYPES = [
  'png',
  'jpeg',
  'webp',
  'tiff',
  'bmp',
  'avif',
  'heic',
] as const satisfies readonly (typeof SUPPORTED_FILE_EXTENSIONS)[number][];

/** The file types served at their own path, so a root-relative URL to one is its file path. */
export const STATIC_ASSET_FILE_TYPES = [
  ...IMAGE_FILE_TYPES,
] as const satisfies readonly (typeof SUPPORTED_FILE_EXTENSIONS)[number][];

/** The formats setup offers: an intentional subset of the supported ones. */
export const SETUP_FILE_FORMATS = [
  'json',
  'md',
  'mdx',
  'ts',
  'js',
  'yaml',
] as const satisfies readonly (typeof SUPPORTED_FILE_EXTENSIONS)[number][];
export type SetupFileFormat = (typeof SETUP_FILE_FORMATS)[number];

export const FILE_EXT_TO_EXT_LABEL = {
  json: 'JSON',
  pot: 'POT',
  mdx: 'MDX',
  md: 'Markdown',
  ts: 'TypeScript',
  js: 'JavaScript',
  yaml: 'YAML',
  html: 'HTML',
  txt: 'Text',
  twilioContentJson: 'Twilio Content JSON',
  lottie: 'Lottie',
  dotStrings: '.strings',
  dotStringsdict: '.stringsdict',
  androidStrings: 'Android strings.xml',
  xcstrings: '.xcstrings',
  srt: 'SubRip subtitles (.srt)',
  resx: '.NET resources (.resx)',
  png: 'PNG images',
  jpeg: 'JPEG images',
  webp: 'WebP images',
  tiff: 'TIFF images',
  bmp: 'BMP images',
  avif: 'AVIF images',
  heic: 'HEIC images',
} satisfies Record<(typeof SUPPORTED_FILE_EXTENSIONS)[number], string>;
