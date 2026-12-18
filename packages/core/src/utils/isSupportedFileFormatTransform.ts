import type { FileFormat } from '@generaltranslation/api';

const SUPPORTED_TRANSFORMATIONS = {
  GTJSON: ['GTJSON'],
  JSON: ['JSON'],
  PO: ['PO'],
  // POT templates can produce translated PO catalog files.
  POT: ['POT', 'PO'],
  YAML: ['YAML'],
  MDX: ['MDX'],
  MD: ['MD'],
  TS: ['TS'],
  JS: ['JS'],
  HTML: ['HTML'],
  TXT: ['TXT'],
  TWILIO_CONTENT_JSON: ['TWILIO_CONTENT_JSON'],
  LOTTIE: ['LOTTIE'],
  SVG: ['SVG'],
  DOT_STRINGS: ['DOT_STRINGS'],
  DOT_STRINGSDICT: ['DOT_STRINGSDICT'],
  ANDROID_STRINGS: ['ANDROID_STRINGS'],
  SRT: ['SRT'],
  RESX: ['RESX'],
  XCSTRINGS: ['XCSTRINGS'],
  PNG: ['PNG'],
  JPEG: ['JPEG'],
  MP4: ['MP4'],
  WEBP: ['WEBP'],
  TIFF: ['TIFF'],
  BMP: ['BMP'],
  AVIF: ['AVIF'],
  HEIC: ['HEIC'],
  GIF: ['GIF'],
  MP3: ['MP3'],
  WEBM: ['WEBM'],
  PDF: ['PDF'],
} as const satisfies Record<FileFormat, FileFormat[]>;

/**
 * This function checks if a file format transformation is supported during translation
 * @param from - The source file format.
 * @param to - The target file format.
 * @returns True if the transformation is supported, false otherwise
 */
export function isSupportedFileFormatTransform(
  from: FileFormat,
  to: FileFormat
): boolean {
  const toFormats: readonly FileFormat[] = SUPPORTED_TRANSFORMATIONS[from];
  return toFormats.includes(to);
}
