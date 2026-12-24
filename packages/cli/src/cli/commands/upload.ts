import {
  fileEncodingSkipReason,
  noDefaultLocaleError,
} from '../../console/index.js';
import {
  exitSync,
  logCollectedFiles,
  logErrorAndExit,
} from '../../console/logging.js';
import { logger } from '../../console/logger.js';
import { getRelative, readFile } from '../../fs/findFilepath.js';
import { readFileContent } from '../../fs/fileContent.js';
import { Settings } from '../../types/index.js';
import { UploadOptions } from '../base.js';
import { extractJson } from '../../formats/json/extractJson.js';
import { validateJsonSchema } from '../../formats/json/utils.js';
import { runUploadFilesWorkflow } from '../../workflows/upload.js';
import { existsSync } from 'node:fs';
import { createFileMapping } from '../../formats/files/fileMapping.js';
import type { FileToUpload } from 'generaltranslation';
import {
  hasValidCredentials,
  hasValidServiceLocales,
} from './utils/validation.js';
import { runPublishWorkflow } from '../../workflows/publish.js';
import {
  aggregateFiles,
  isUnparsableFile,
} from '../../formats/files/aggregateFiles.js';
import { recordWarning } from '../../state/translateWarnings.js';
import {
  parseXcstringsCatalog,
  serializeXcstringsSlice,
  sliceTranslationCatalog,
  type XcstringsCatalog,
} from '../../formats/xcstrings/parseXcstrings.js';
import { resolveCanonicalLocale } from '../../utils/api.js';
import { collectParaglideContext } from '../../paraglide/collectParaglideContext.js';

/**
 * Sends multiple files to the API for translation
 * @param settings - Translation options including API settings
 * @returns Promise that resolves when translation is complete
 */
export async function upload(
  settings: Settings & UploadOptions
): Promise<void> {
  if (!settings.files) {
    return;
  }

  const additionalOptions = settings.options || {};
  const {
    resolvedPaths: filePaths,
    placeholderPaths,
    transformPaths,
    transformFormats,
  } = settings.files;

  if (settings.files?.parsingFlags?.json?.includeSourceCodeContext) {
    await collectParaglideContext();
  }

  // Reuse the same source aggregation path as translate/stage so source
  // parsing behavior stays consistent across commands.
  const { files: allFiles, publishMap } = await aggregateFiles(settings);
  const sourceFileNames = new Set(allFiles.map((file) => file.fileName));
  const compositeJsonFiles = new Map<
    string,
    { filePath: string; content: string }
  >();

  if (filePaths.json) {
    for (const filePath of filePaths.json) {
      const relativePath = getRelative(filePath);
      if (!sourceFileNames.has(relativePath)) continue;

      const jsonSchema = validateJsonSchema(additionalOptions, filePath);
      if (jsonSchema?.composite) {
        compositeJsonFiles.set(relativePath, {
          filePath,
          content: readFile(filePath),
        });
      }
    }
  }

  // Translation files are validated like their sources in aggregateFiles.
  const skipValidation = additionalOptions.skipFileValidation;
  const translationParseFormats = new Map<string, 'JSON' | 'YAML'>();
  if (!skipValidation?.json) {
    for (const filePath of [
      ...(filePaths.json ?? []),
      ...(filePaths.twilioContentJson ?? []),
    ]) {
      translationParseFormats.set(getRelative(filePath), 'JSON');
    }
  }
  if (!skipValidation?.yaml) {
    for (const filePath of filePaths.yaml ?? []) {
      translationParseFormats.set(getRelative(filePath), 'YAML');
    }
  }

  // An .xcstrings catalog carries its own translations, so each locale's
  // upload is a slice of the same file rather than a separate translation
  // file. Catalogs aggregateFiles could not parse are already reported.
  const xcstringsCatalogs = new Map<string, XcstringsCatalog>();
  if (filePaths.xcstrings) {
    for (const filePath of filePaths.xcstrings) {
      const relativePath = getRelative(filePath);
      if (!sourceFileNames.has(relativePath)) continue;
      xcstringsCatalogs.set(
        relativePath,
        parseXcstringsCatalog(readFile(filePath))
      );
    }
  }

  if (allFiles.length === 0) {
    logger.error(
      'No files to upload were found. Check your configuration and try again.'
    );
    return;
  }

  if (!settings.defaultLocale) {
    return logErrorAndExit(noDefaultLocaleError);
  }
  // Validate credentials and service locales if not in dry run
  if (
    !settings.dryRun &&
    (!hasValidCredentials(settings) || !hasValidServiceLocales(settings))
  )
    return exitSync(1);

  const locales = settings.locales || [];
  // Create file mapping for all file types
  const fileMapping = createFileMapping(
    filePaths,
    placeholderPaths,
    transformPaths,
    transformFormats,
    locales,
    settings.defaultLocale
  );

  // construct object
  const uploadData = allFiles.map((file) => {
    const sourceFile: FileToUpload = { ...file };

    const translations: FileToUpload[] = [];
    const compositeInfo = compositeJsonFiles.get(file.fileName);
    const xcstringsCatalog = xcstringsCatalogs.get(file.fileName);

    for (const locale of locales) {
      if (xcstringsCatalog) {
        // Catalog keys are canonical tags; the configured locale may be an alias.
        const slice = sliceTranslationCatalog(
          xcstringsCatalog,
          resolveCanonicalLocale(locale)
        );
        // A locale the catalog does not carry has nothing to upload
        if (!slice) continue;
        translations.push({
          content: serializeXcstringsSlice(slice),
          fileName: file.fileName,
          fileFormat: file.transformFormat ?? file.fileFormat,
          dataFormat: file.dataFormat,
          locale,
          fileId: file.fileId,
          versionId: file.versionId,
        });
      } else if (compositeInfo) {
        // Composite JSON: extract translations from the same source file
        const extracted = extractJson(
          compositeInfo.content,
          compositeInfo.filePath,
          additionalOptions,
          locale,
          settings.defaultLocale
        );
        if (extracted) {
          translations.push({
            content: extracted,
            fileName: file.fileName,
            fileFormat: file.transformFormat ?? file.fileFormat,
            dataFormat: file.dataFormat,
            locale,
            fileId: file.fileId,
            versionId: file.versionId,
          });
        }
      } else {
        // Non-composite: look for separate translation files
        const translatedFileName = fileMapping[locale]?.[file.fileName];
        if (translatedFileName && existsSync(translatedFileName)) {
          const translationFormat = file.transformFormat ?? file.fileFormat;
          let translatedContent: string;
          try {
            translatedContent = readFileContent(
              translatedFileName,
              translationFormat
            );
          } catch (error) {
            // One undecodable locale should not block the others: skip it and
            // report it in the summary.
            const relativePath = getRelative(translatedFileName);
            const reason = fileEncodingSkipReason(error);
            logger.warn(`Skipping ${relativePath}: ${reason}`);
            recordWarning('skipped_file', relativePath, reason);
            continue;
          }
          const parseFormat = translationParseFormats.get(file.fileName);
          if (
            parseFormat &&
            isUnparsableFile(
              translatedContent,
              getRelative(translatedFileName),
              parseFormat
            )
          ) {
            continue;
          }
          translations.push({
            content: translatedContent,
            fileName: translatedFileName,
            fileFormat: translationFormat,
            dataFormat: file.dataFormat,
            locale,
            fileId: file.fileId,
            versionId: file.versionId,
          });
        }
      }
    }
    return {
      source: sourceFile,
      translations,
    };
  });

  // Dry run
  if (settings.dryRun) {
    logger.success(`Dry run: No files were uploaded to General Translation.`);
    // Composite files and catalogs carry their translations in the source file
    const fileNames = new Set(
      uploadData.flatMap(({ source, translations }) =>
        [source, ...translations].map((file) => file.fileName)
      )
    );
    logCollectedFiles([...fileNames].map((fileName) => ({ fileName })));
    return;
  }

  try {
    // Send all files in a single API call
    const { branchData, uploadedFiles } = await runUploadFilesWorkflow({
      files: uploadData,
      options: settings,
    });

    // Publish files to CDN if publish config exists; files whose upload
    // failed are skipped
    const uploadedFileIds = new Set(uploadedFiles.map((file) => file.fileId));
    await runPublishWorkflow(
      allFiles.filter((file) => uploadedFileIds.has(file.fileId)),
      publishMap,
      branchData.currentBranch.id,
      settings
    );
  } catch (error) {
    logErrorAndExit(`Error uploading files: ${error}`);
  }
}
