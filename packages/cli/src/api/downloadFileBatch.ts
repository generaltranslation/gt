import * as fs from 'fs';
import * as path from 'path';
import { isBinaryFileFormat, type ProjectHandle } from 'generaltranslation';
import type { QueryFilesContentResponse } from '@generaltranslation/api';
import { logger } from '../console/logger.js';
import { Settings } from '../types/index.js';
import { validateJsonSchema } from '../formats/json/utils.js';
import { validateYamlSchema } from '../formats/yaml/utils.js';
import { mergeJson } from '../formats/json/mergeJson.js';
import { extractJson } from '../formats/json/extractJson.js';
import { mergeXcstringsLocale } from '../formats/xcstrings/mergeXcstrings.js';
import { mergeYaml } from '../formats/yaml/mergeYaml.js';
import { extractYaml } from '../formats/yaml/extractYaml.js';
import {
  resolveMintlifyRefs,
  shouldResolveRefs,
} from '../utils/resolveMintlifyRefs.js';
import {
  readLockfile,
  writeLockfile,
  findOrCreateEntry,
} from '../fs/config/downloadedVersions.js';
import { recordDownloaded, recordRemerged } from '../state/recentDownloads.js';
import { recordWarning } from '../state/translateWarnings.js';
import type { FileStatusTracker } from '../workflows/steps/PollJobsStep.js';
import { SUPPORTED_FILE_EXTENSIONS } from '../formats/files/supportedFiles.js';
import { hasNonIdentityFileFormatTransformForType } from '../formats/files/transformFormat.js';
import { getRelative } from '../fs/findFilepath.js';
import { encodeFileContent } from '../fs/fileContent.js';
import {
  getInlineElementsLabel,
  type InlineLibrary,
} from '../types/libraries.js';

/**
 * The platform withholds unapproved review-gated GTJSON components from
 * served output. Reports the delta between the source component count and
 * the served content so partially-served files don't read as fully
 * translated — for both fresh downloads and already-downloaded skips.
 */
function reportWithheldGtJsonComponents(
  fileFormat: string | undefined,
  servedContent: string,
  componentCount: number | undefined,
  locale: string,
  inlineLibrary?: InlineLibrary
): void {
  if (fileFormat !== 'GTJSON' || componentCount == null) return;
  const received = countGtJsonEntries(servedContent);
  if (received == null) return;
  const withheld = componentCount - received;
  if (withheld > 0) {
    recordWarning(
      'pending_review',
      `<${getInlineElementsLabel(inlineLibrary)}>`,
      `${withheld} component translation(s) for locale ${locale} require review and are not approved yet`
    );
  }
}

/**
 * Counts entries in downloaded GTJSON output, tolerating both the flat
 * public shape and a wrapped { type, data } shape.
 */
function countGtJsonEntries(content: string): number | undefined {
  try {
    const parsed: unknown = JSON.parse(content);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return undefined;
    }
    const entries =
      'type' in parsed &&
      parsed.type === 'GTJSON' &&
      'data' in parsed &&
      parsed.data &&
      typeof parsed.data === 'object' &&
      !Array.isArray(parsed.data)
        ? parsed.data
        : parsed;
    return Object.keys(entries).length;
  } catch {
    return undefined;
  }
}

function sortJsonString(data: string): string {
  return JSON.stringify(JSON.parse(data), sortKeys, 2);
}

function sortKeys(_key: string, value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  );
}

/**
 * Merges translated content with the current source file for schema-based formats.
 */
function mergeWithSource(
  translatedContent: string,
  locale: string,
  inputPath: string,
  options: Settings
): string {
  if (shouldSkipSourceFormatMerge(inputPath, options)) {
    return translatedContent;
  }
  if (!options.options) return translatedContent;

  const jsonSchema = options.options.jsonSchema
    ? validateJsonSchema(options.options, inputPath)
    : null;
  const yamlSchema =
    !jsonSchema && options.options.yamlSchema
      ? validateYamlSchema(options.options, inputPath)
      : null;

  if (!jsonSchema && !yamlSchema) return translatedContent;

  const sourceContent = fs.readFileSync(inputPath, 'utf8');
  if (!sourceContent) return translatedContent;

  if (jsonSchema) {
    // Resolve $ref before merging if configured
    let resolvedSourceContent = sourceContent;
    if (shouldResolveRefs(inputPath, options.options)) {
      try {
        const json = JSON.parse(sourceContent);
        const { resolved } = resolveMintlifyRefs(json, inputPath);
        resolvedSourceContent = JSON.stringify(resolved, null, 2);
      } catch {
        // Fall through with original content
      }
    }
    const [merged] = mergeJson(
      resolvedSourceContent,
      inputPath,
      options.options,
      [{ translatedContent, targetLocale: locale }],
      options.defaultLocale,
      options.locales
    );
    return merged ?? translatedContent;
  } else {
    const [merged] = mergeYaml(
      sourceContent,
      inputPath,
      options.options,
      [{ translatedContent, targetLocale: locale }],
      options.defaultLocale
    );
    return merged ?? translatedContent;
  }
}

/**
 * Determines whether a source file should be skipped for schema re-merging.
 * @param inputPath - The path of the source file
 * @param options - The settings for the project
 * @returns True if the source file should be skipped for schema re-merging, false otherwise
 */
function shouldSkipSourceFormatMerge(
  inputPath: string,
  options: Settings
): boolean {
  for (const fileType of SUPPORTED_FILE_EXTENSIONS) {
    if (!hasNonIdentityFileFormatTransformForType(options, fileType)) continue;

    const transformedSourcePaths = options.files.resolvedPaths[fileType] || [];
    if (
      transformedSourcePaths.some(
        (sourcePath) => getRelative(sourcePath) === inputPath
      )
    ) {
      return true;
    }
  }

  return false;
}

export type BatchedFiles = {
  branchId: string;
  fileId: string;
  versionId: string;
  locale: string;
  outputPath: string;
  inputPath: string;
}[];

type FileContentResult = QueryFilesContentResponse['results'][number];

/** A ready file: its content inline, or for media too large to inline, a signed URL. */
type DownloadedFile = FileContentResult & {
  fileFormat: NonNullable<FileContentResult['fileFormat']>;
} & ({ data: string } | { data: null; downloadUrl: string });

/**
 * Saves a streamed download through a sibling file, so a download that is cut
 * off never leaves a truncated file where the last one was.
 */
async function saveDownload(
  download: ReadableStream<Uint8Array>,
  outputPath: string
) {
  const partialPath = `${outputPath}.part`;
  try {
    await fs.promises.writeFile(partialPath, download);
    await fs.promises.rename(partialPath, outputPath);
  } catch (error) {
    // A write that fails before reading leaves the download open.
    await download.cancel().catch(() => {});
    await fs.promises.rm(partialPath, { force: true });
    throw error;
  }
}

/**
 * Opens a file's content, inline or from its signed URL. The URL lasts 15 minutes
 * and files download one at a time, so it is requested when the file's turn comes.
 */
async function openDownload(
  project: ProjectHandle,
  file: BatchedFiles[number],
  onPending: () => void
): Promise<ReadableStream<Uint8Array>> {
  // The client already retried these requests, so their failures are final.
  const [fresh] = (await project.queryFilesContent([file])).results;
  if (fresh?.status === 'ready') {
    if (typeof fresh.data === 'string') {
      // The client decodes inline text; only binary formats stay base64.
      return new Blob([
        Buffer.from(
          fresh.data,
          fresh.fileFormat && isBinaryFileFormat(fresh.fileFormat)
            ? 'base64'
            : 'utf8'
        ),
      ]).stream();
    }
    if (fresh.downloadUrl) {
      return project.fetchFileDownload(fresh.downloadUrl);
    }
  }
  if (!fresh) throw new Error('The API returned no result for the file');
  if (fresh.status === 'pending') onPending();
  throw new Error(
    fresh.status === 'ready'
      ? 'The API returned the file as ready without its content'
      : `The API returned the file as ${fresh.status}`
  );
}

/** Passes `download` through, calling `onError` when reading it fails. */
function onReadError(
  download: ReadableStream<Uint8Array>,
  onError: () => void
): ReadableStream<Uint8Array> {
  const reader = download.getReader();
  return new ReadableStream({
    async pull(controller) {
      const chunk = await reader.read().catch((error: unknown) => {
        onError();
        throw error;
      });
      if (chunk.done) controller.close();
      else controller.enqueue(chunk.value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

export type DownloadFileBatchResult = {
  successful: BatchedFiles;
  failed: BatchedFiles;
  skipped: BatchedFiles;
  /** Not downloaded yet but worth requesting again: pending on the server, or a media download that broke off. */
  retryable: BatchedFiles;
};
/**
 * Downloads multiple translation files in a single batch request
 * @param project - The project the files belong to
 * @param fileTracker - Current translation status keyed by file identity
 * @param files - Array of files to download with their output paths
 * @param options - Resolved CLI settings used for merge and lockfile behavior
 * @param forceDownload - Whether to bypass an up-to-date local translation
 * @param inlineLibrary - Inline runtime used to label the shared GTJSON file
 * @returns The successful, skipped, failed and retryable files
 */
export async function downloadFileBatch(
  project: ProjectHandle,
  fileTracker: FileStatusTracker,
  files: BatchedFiles,
  options: Settings,
  forceDownload: boolean = false,
  inlineLibrary?: InlineLibrary
): Promise<DownloadFileBatchResult> {
  // Local record of what version was last downloaded for each fileName:locale
  const {
    data: downloadedVersions,
    entryMap,
    originalV1,
  } = readLockfile(options);
  let didUpdateDownloadedLock = false;

  // Create a map of requested file keys to the file object
  const requestedFileMap = new Map(
    files.map((file) => [
      `${file.branchId}:${file.fileId}:${file.versionId}:${file.locale}`,
      file,
    ])
  );
  const result: DownloadFileBatchResult = {
    successful: [],
    failed: [],
    skipped: [],
    retryable: [],
  };

  // Create a map of translationId to outputPath for easier lookup
  const outputPathMap = new Map(
    files.map((file) => [
      `${file.branchId}:${file.fileId}:${file.versionId}:${file.locale}`,
      file.outputPath,
    ])
  );

  let results: QueryFilesContentResponse['results'];
  try {
    ({ results } = await project.queryFilesContent(files));
  } catch (error) {
    logger.error(
      `An unexpected error occurred while downloading files: ` + error
    );
    // The transport already retried a read failure that may clear.
    result.failed = files;
    return result;
  }

  try {
    // Results follow the selector order; pending files are retryable, missing files failed
    result.retryable = files.filter(
      (_, index) => results[index]?.status === 'pending'
    );
    const downloadedFiles = results.flatMap((file): DownloadedFile[] => {
      if (file.status !== 'ready' || !file.fileFormat) return [];
      const { data, downloadUrl, fileFormat } = file;
      if (typeof data === 'string') return [{ ...file, data, fileFormat }];
      // Media too large to return inline comes as a signed URL instead.
      return downloadUrl
        ? [{ ...file, data: null, downloadUrl, fileFormat }]
        : [];
    });

    // Process each file in the response
    for (const file of downloadedFiles) {
      const fileKey = `${file.branchId}:${file.fileId}:${file.versionId}:${file.locale}`;
      const requestedFile = requestedFileMap.get(fileKey);
      if (!requestedFile) {
        continue;
      }
      // Set when the file is pending again or its stream breaks, not when the request or the local save fails.
      let requestAgain = false;
      const markRequestAgain = () => {
        requestAgain = true;
      };
      try {
        const outputPath = outputPathMap.get(fileKey);
        const fileProperties = fileTracker.completed.get(fileKey);

        if (!outputPath || !fileProperties) {
          logger.warn(`No input/output path found for file: ${fileKey}`);
          recordWarning(
            'failed_download',
            fileKey,
            'No input/output path found'
          );
          result.failed.push(requestedFile);
          continue;
        }

        const {
          fileId,
          versionId,
          locale,
          branchId,
          fileName: inputPath,
        } = fileProperties;

        // Ensure the directory exists
        const dir = path.dirname(outputPath);
        if (!fs.existsSync(dir)) {
          fs.mkdirSync(dir, { recursive: true });
        }
        // If a local translation already exists for the same source version, skip overwrite
        const existingEntry = entryMap.get(fileId);
        const downloadedTranslation =
          existingEntry?.versionId === versionId
            ? existingEntry.translations[locale]
            : undefined;
        const fileExists = fs.existsSync(outputPath);

        // Binary formats (e.g. LOTTIE zip bundles) carry base64 content that must
        // not go through the text merge/sort path — decode straight to bytes and
        // write. Skip only when an unchanged local translation already exists.
        if (file.data === null || isBinaryFileFormat(file.fileFormat)) {
          if (!forceDownload && fileExists && downloadedTranslation) {
            result.skipped.push(requestedFile);
            continue;
          }
          if (file.data === null) {
            const download = await openDownload(
              project,
              requestedFile,
              markRequestAgain
            );
            await saveDownload(
              onReadError(download, markRequestAgain),
              outputPath
            );
            // No metadata: hashing the output would read all of it into memory.
            recordDownloaded(outputPath);
          } else {
            await fs.promises.writeFile(
              outputPath,
              Buffer.from(file.data, 'base64')
            );
            recordDownloaded(outputPath, {
              branchId,
              fileId,
              versionId,
              locale,
              fileFormat: file.fileFormat,
              inputPath,
            });
          }
          result.successful.push(requestedFile);
          if (fileId && versionId && locale) {
            const entry = findOrCreateEntry(
              entryMap,
              downloadedVersions.entries,
              fileId,
              versionId
            );
            entry.fileName = inputPath;
            entry.translations[locale] = {
              updatedAt: new Date().toISOString(),
              // Store a relative path (matches the text path) so gt-lock.json
              // stays portable and the skip-on-re-download check matches.
              fileName: getRelative(outputPath),
            };
            // A staged entry tracks the whole file, not one locale. Keep it
            // staged until every configured locale has downloaded, so a partial
            // batch (locales still translating) doesn't abandon the rest.
            if (entry.staged) {
              entry.staged = !options.locales.every(
                (l) => entry.translations[l]
              );
            }
            didUpdateDownloadedLock = true;
          }
          continue;
        }

        // In-place translation files (composite schema JSON, .xcstrings
        // catalogs) merge translations into the source file itself, so
        // outputPath always exists and the lock can't tell whether this
        // locale's content or derived split outputs (e.g. {locale}/docs.json)
        // are still on disk. Always merge fresh API data so they are
        // regenerated every run; local edits to translated output are
        // preserved via `gt save-local`.
        const isXcstringsCatalog = file.fileFormat === 'XCSTRINGS';
        const isInPlaceComposite = options.options?.jsonSchema
          ? !!validateJsonSchema(options.options, inputPath)?.composite
          : false;
        const isInPlaceTranslationFile =
          isXcstringsCatalog || isInPlaceComposite;

        if (
          !forceDownload &&
          fileExists &&
          downloadedTranslation &&
          !isInPlaceTranslationFile
        ) {
          // For schema-based files, re-merge with current source in case
          // non-translatable fields changed (skip the API download, not the merge)
          try {
            let existingContent = fs.readFileSync(outputPath, 'utf8');
            // Resolve $ref before extraction if configured
            if (shouldResolveRefs(outputPath, options.options)) {
              try {
                const json = JSON.parse(existingContent);
                const { resolved } = resolveMintlifyRefs(json, outputPath);
                existingContent = JSON.stringify(resolved, null, 2);
              } catch {
                // Fall through with original content
              }
            }
            const jsonExtracted = options.options?.jsonSchema
              ? extractJson(
                  existingContent,
                  inputPath,
                  options.options,
                  locale,
                  options.defaultLocale
                )
              : null;
            const extracted =
              jsonExtracted ??
              (options.options?.yamlSchema
                ? extractYaml(existingContent, inputPath, options.options)
                : null);
            if (extracted) {
              const remerged = mergeWithSource(
                extracted,
                locale,
                inputPath,
                options
              );
              if (remerged !== existingContent) {
                await fs.promises.writeFile(outputPath, remerged);
              }
              // Track for postprocessing (e.g. openapi path localization)
              // even when the API download was skipped
              recordRemerged(outputPath);
            }
          } catch (error) {
            // If re-merge fails, still count as skipped — not worth failing
            // the download, but surface it so missing output is diagnosable
            logger.warn(
              `Failed to re-merge existing translation for ${outputPath} (${locale}): ${error}`
            );
          }
          // Even when the local copy is current, the served content may
          // still be missing review-withheld components — keep reporting
          reportWithheldGtJsonComponents(
            file.fileFormat,
            file.data,
            fileProperties.componentCount,
            locale,
            inlineLibrary
          );
          result.skipped.push(requestedFile);
          continue;
        }
        let data: string;
        if (isXcstringsCatalog) {
          // The pinned serializer owns the bytes and the JSON key sorter below
          // must never see them. JSON.parse hoists integer-like keys ("404")
          // first; versionId is unaffected (slices come from the parsed object)
          // and Xcode re-sorts on its next save, so the only effect is a
          // one-time reorder.
          data = mergeXcstringsLocale(file.data, locale, inputPath);
        } else {
          data = mergeWithSource(file.data, locale, inputPath, options);

          // Sort GTJSON keys for stable diffs
          if (file.fileFormat === 'GTJSON') {
            try {
              data = sortJsonString(data);
            } catch (error) {
              logger.warn(`Failed to sort JSON file: ${fileKey}: ` + error);
            }
          }
        }

        // Write the file to disk
        await fs.promises.writeFile(
          outputPath,
          encodeFileContent(data, file.fileFormat, inputPath, outputPath)
        );
        // Track as downloaded with metadata for downstream postprocessing
        recordDownloaded(outputPath, {
          branchId,
          fileId,
          versionId,
          locale,
          fileFormat: file.fileFormat,
          inputPath,
        });

        reportWithheldGtJsonComponents(
          file.fileFormat,
          data,
          fileProperties.componentCount,
          locale,
          inlineLibrary
        );

        result.successful.push(requestedFile);
        if (fileId && versionId && locale) {
          const entry = findOrCreateEntry(
            entryMap,
            downloadedVersions.entries,
            fileId,
            versionId
          );
          entry.fileName = inputPath;
          // Keep the hash upload recorded until postprocessing re-hashes the file
          entry.translations[locale] = {
            ...entry.translations[locale],
            updatedAt: new Date().toISOString(),
            fileName: getRelative(outputPath),
          };
          // A staged entry tracks the whole file, not one locale. Keep it
          // staged until every configured locale has downloaded, so a partial
          // batch (locales still translating) doesn't abandon the rest.
          if (entry.staged) {
            entry.staged = !options.locales.every((l) => entry.translations[l]);
          }
          didUpdateDownloadedLock = true;
        }
      } catch (error) {
        // A pending or cut-off download gets a new URL when the file is requested again.
        if (requestAgain) {
          logger.warn(
            `Download of ${fileKey} did not complete and will be requested again: ${error}`
          );
          result.retryable.push(requestedFile);
          continue;
        }
        logger.error(`Error saving file ${fileKey}: ` + error);
        recordWarning(
          'failed_download',
          fileKey,
          `Error saving file: ${error}`
        );
        result.failed.push(requestedFile);
      }
    }

    // Add any files that weren't in the response, and aren't pending, to the failed list
    const pendingFiles = new Set(result.retryable);
    const downloadedFileKeys = new Set(
      downloadedFiles.map(
        (file) =>
          `${file.branchId}:${file.fileId}:${file.versionId}:${file.locale}`
      )
    );
    for (const [fileKey, requestedFile] of requestedFileMap.entries()) {
      if (
        !downloadedFileKeys.has(fileKey) &&
        !pendingFiles.has(requestedFile)
      ) {
        result.failed.push(requestedFile);
      }
    }

    // Persist any updates to the downloaded map at the end of a successful cycle
    if (didUpdateDownloadedLock) {
      writeLockfile(downloadedVersions, originalV1);
      didUpdateDownloadedLock = false;
    }
    return result;
  } catch (error) {
    logger.error(
      `An unexpected error occurred while downloading files: ` + error
    );
  }

  // A local failure is not retried: mark every file not yet saved or skipped as failed
  const settledFiles = new Set([...result.successful, ...result.skipped]);
  result.failed = [...requestedFileMap.values()].filter(
    (file) => !settledFiles.has(file)
  );
  result.retryable = [];
  if (didUpdateDownloadedLock) {
    writeLockfile(downloadedVersions, originalV1);
  }
  return result;
}
