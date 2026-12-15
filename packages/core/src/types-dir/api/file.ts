import type {
  FileDataFormat,
  FileFormat,
  JsonObject,
} from '@generaltranslation/api';
import { Updates } from './enqueueFiles';

/**
 * File formats whose content travels through the pipeline already
 * base64-encoded, so the usual UTF-8 encode/decode steps are skipped and the
 * bytes reach the API unaltered.
 *
 * LOTTIE qualifies because it is a zip bundle. Apple's `.strings` and
 * `.stringsdict` do not: they are text in whichever encoding Xcode wrote, and
 * the client decodes that to UTF-8 before upload and restores it on write, so
 * only the client ever handles their bytes.
 */
const BINARY_FILE_FORMATS: ReadonlySet<FileFormat> = new Set<FileFormat>([
  'LOTTIE',
  'PNG',
  'JPEG',
  'MP4',
  'WEBP',
  'TIFF',
  'BMP',
  'AVIF',
  'HEIC',
  'GIF',
  'MP3',
  'WEBM',
  'PDF',
]);

/**
 * Whether a file format's content is carried as base64 end-to-end rather than
 * as a UTF-8 text string.
 *
 * @param fileFormat - File format to test.
 */
export function isBinaryFileFormat(fileFormat: FileFormat): boolean {
  return BINARY_FILE_FORMATS.has(fileFormat);
}

/**
 * Metadata for files or entries.
 */
type FormatMetadata = JsonObject | Updates[number]['metadata'];

/**
 * File object structure for uploading files.
 */
export type FileToUpload = Omit<FileReference, 'branchId'> & {
  /** File content as UTF-8 text, or base64 for binary formats. */
  content: string;
  /** Source locale of the file, as a BCP 47 tag or custom mapping alias. */
  locale: string;
  /** Requested output file format for generated translations. */
  transformFormat?: FileFormat;
  /** Format-specific JSON metadata for the file. */
  formatMetadata?: FormatMetadata;
  /** Target branch identifier. */
  branchId?: string;
  /** Branch merged into this branch to reuse its head version and translations. */
  incomingBranchId?: string;
  /** Branch this branch was created from to reuse existing translations when absent on this branch. */
  checkedOutBranchId?: string;
};

/**
 * Identifies a versioned file on a branch.
 */
export type FileReference = {
  /** File identifier. */
  fileId: string;
  /** Source version identifier. */
  versionId: string;
  /** Branch identifier. */
  branchId: string;
  /** File name or relative path. */
  fileName: string;
  /** Source file format. */
  fileFormat: FileFormat;
  /** Requested output file format for generated translations. */
  transformFormat?: FileFormat;
  /** Embedded string format inside structured files. */
  dataFormat?: FileDataFormat;
};
