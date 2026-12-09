import fs from 'node:fs';
import type { FileTranslationJob } from '../../workflows/steps/EnqueueStep.js';
import { TranslateFlags } from '../../types/index.js';
import { Settings } from '../../types/index.js';
import {
  FileTranslationData,
  runDownloadWorkflow,
} from '../../workflows/download.js';
import { createFileMapping } from '../../formats/files/fileMapping.js';
import copyFile from '../../fs/copyFile.js';
import flattenJsonFiles from '../../utils/flattenJsonFiles.js';
import localizeStaticUrls from '../../utils/localizeStaticUrls.js';
import localizeRelativeAssets from '../../utils/localizeRelativeAssets.js';
import processAnchorIds from '../../utils/processAnchorIds.js';
import {
  addExplicitAnchorIds,
  extractHeadingInfo,
} from '../../utils/addExplicitAnchorIds.js';
import localizeStaticImports from '../../utils/localizeStaticImports.js';
import { postprocessMintlify } from '../../formats/files/postprocess/mintlify.js';
import { keepUntranslatedPagePaths } from '../../formats/files/postprocess/keepUntranslatedPagePaths.js';
import { BranchData } from '../../types/branch.js';
import {
  getDownloadedBranchId,
  getDownloadedMeta,
  type DownloadMeta,
} from '../../state/recentDownloads.js';
import { persistPostProcessHashes } from '../../utils/persistPostprocessHashes.js';
import { runPublishWorkflow } from '../../workflows/publish.js';
import {
  STATIC_ASSET_FILE_TYPES,
  SUPPORTED_FILE_EXTENSIONS,
} from '../../formats/files/supportedFiles.js';
import {
  CONFIG_FILE_TYPE_TO_FILE_FORMAT,
  hasNonIdentityFileFormatTransformForType,
} from '../../formats/files/transformFormat.js';
import { getRelative } from '../../fs/findFilepath.js';
import { readFileContent } from '../../fs/fileContent.js';
import { readLockfile } from '../../fs/config/downloadedVersions.js';
import { hashStringSync } from '../../utils/hash.js';
import type { InlineLibrary } from '../../types/libraries.js';

// Downloads translations that were completed
export async function handleTranslate(
  options: TranslateFlags,
  settings: Settings,
  fileVersionData: FileTranslationData | undefined,
  jobData: FileTranslationJob[] | undefined,
  branchData: BranchData | undefined,
  publishMap?: Map<string, boolean>,
  inlineLibrary?: InlineLibrary
) {
  if (fileVersionData) {
    const {
      resolvedPaths,
      placeholderPaths,
      transformPaths,
      transformFormats,
    } = settings.files;

    const fileMapping = createFileMapping(
      resolvedPaths,
      placeholderPaths,
      transformPaths,
      transformFormats,
      settings.locales,
      settings.defaultLocale
    );
    // Check for remaining translations
    await runDownloadWorkflow({
      fileVersionData: fileVersionData,
      jobData: jobData,
      branchData: branchData,
      locales: settings.locales,
      timeoutDuration: options.timeout,
      resolveOutputPath: (sourcePath, locale) =>
        fileMapping[locale]?.[sourcePath] ?? null,
      options: settings,
      inlineLibrary,
      forceRetranslation: options.force,
      forceDownload: options.forceDownload || options.force, // if force is true should also force download
    });

    // Publish/unpublish files after translations are downloaded
    if (publishMap && branchData?.currentBranch.id) {
      const files = Object.entries(fileVersionData).map(([fileId, data]) => ({
        fileId,
        versionId: data.versionId,
        fileName: data.fileName,
      }));
      await runPublishWorkflow(
        files,
        publishMap,
        branchData.currentBranch.id,
        settings
      );
    }
  }
}

export async function postProcessTranslations(
  settings: Settings,
  includeFiles?: Set<string>
) {
  const postProcessIncludes = filterPostProcessIncludesForFormatTransforms(
    settings,
    includeFiles
  );
  if (includeFiles && postProcessIncludes?.size === 0) return;

  await postprocessMintlify(settings, postProcessIncludes);

  // A translated asset downloaded without its pages: those on disk are localized again.
  const revisitedPages = settings.options?.experimentalLocalizeStaticUrls
    ? pagesOfDownloadedAssets(settings, postProcessIncludes)
    : [];
  const withRevisitedPages =
    postProcessIncludes &&
    new Set([
      ...postProcessIncludes,
      ...revisitedPages.map(({ page }) => page),
    ]);

  // Localize static urls (/docs -> /[locale]/docs) and preserve anchor IDs for non-default locales
  // Default locale is processed earlier in the flow in base.ts
  if (settings.options?.experimentalLocalizeStaticUrls) {
    const nonDefaultLocales = settings.locales.filter(
      (locale) => locale !== settings.defaultLocale
    );
    if (nonDefaultLocales.length > 0) {
      await localizeStaticUrls(settings, nonDefaultLocales, withRevisitedPages);
      restoreHeadingIds(settings, revisitedPages);
    }
  }

  // Point transformed page paths (e.g. docs navigation) at the default-locale
  // page when the localized page was not translated
  keepUntranslatedPagePaths(settings, postProcessIncludes);

  // Rewrite relative asset URLs in translated md/mdx files
  if (settings.options?.experimentalLocalizeRelativeAssets) {
    const nonDefaultLocales = settings.locales.filter(
      (locale) => locale !== settings.defaultLocale
    );
    if (nonDefaultLocales.length > 0) {
      await localizeRelativeAssets(
        settings,
        nonDefaultLocales,
        postProcessIncludes
      );
    }
  }

  // Localize static imports (import Snippet from /snippets/file.mdx -> import Snippet from /snippets/[locale]/file.mdx)
  if (settings.options?.experimentalLocalizeStaticImports) {
    await localizeStaticImports(settings, postProcessIncludes);
  }

  const shouldProcessAnchorIds =
    settings.options?.experimentalLocalizeStaticUrls ||
    settings.options?.experimentalAddHeaderAnchorIds;

  // Add explicit anchor IDs to translated MDX/MD files to preserve navigation.
  // Uses escaped inline \{#id\} by default, or Mintlify's native {#id} if
  // experimentalAddHeaderAnchorIds is 'mintlify'.
  //
  // Runs last of the md/mdx passes: the others re-stringify the document, which
  // re-indents headings nested in JSX and would otherwise move them out from
  // under the anchors placed here.
  if (shouldProcessAnchorIds) {
    await processAnchorIds(settings, postProcessIncludes);
  }

  // Flatten json files into a single file
  if (settings.options?.experimentalFlattenJsonFiles) {
    await flattenJsonFiles(settings, postProcessIncludes);
  }

  // Copy files to the target locale
  if (settings.options?.copyFiles) {
    await copyFile(settings);
  }

  // Record postprocessed content hashes for newly downloaded files
  const hashed = new Map(getDownloadedMeta());
  for (const { page, meta } of revisitedPages) {
    if (meta) hashed.set(page, [meta]);
  }
  persistPostProcessHashes(settings, withRevisitedPages, hashed);
}

type RevisitedPage = {
  page: string;
  source: string;
  fileType: 'md' | 'mdx';
  /** What the page held before it was revisited. */
  content: string;
  /** Records the page's hash once it is rewritten. A page with a local edit has none: its recorded hash must stay. */
  meta?: DownloadMeta;
};

/**
 * Rewriting a page re-indents the headings nested in JSX, out of where
 * Mintlify reads a custom heading ID. The anchor pass puts them back, here
 * with the IDs the page had and not its source's: the source may have changed
 * since the page was translated, and the page's links have not.
 */
function restoreHeadingIds(settings: Settings, pages: RevisitedPage[]) {
  for (const { page, source, fileType, content } of pages) {
    const rewritten = readFileContent(
      page,
      CONFIG_FILE_TYPE_TO_FILE_FORMAT[fileType]
    );
    if (rewritten === content) continue;
    const result = addExplicitAnchorIds(
      rewritten,
      extractHeadingInfo(content),
      settings,
      source,
      page,
      fileType
    );
    if (result.hasChanges) fs.writeFileSync(page, result.content, 'utf8');
  }
}

/**
 * The pages already on disk in a locale that a translated static asset was
 * downloaded for in this run without them: they still point at the source
 * asset.
 */
function pagesOfDownloadedAssets(
  settings: Settings,
  includeFiles: Set<string> | undefined
): RevisitedPage[] {
  const pages: RevisitedPage[] = [];
  if (!includeFiles) return pages;

  const { resolvedPaths, placeholderPaths, transformPaths, transformFormats } =
    settings.files;
  const assets = new Set(
    STATIC_ASSET_FILE_TYPES.flatMap((type) => resolvedPaths[type] ?? []).map(
      getRelative
    )
  );
  const branchId = getDownloadedBranchId();
  if (assets.size === 0 || !branchId) return pages;

  const { entryMap } = readLockfile({ ...settings, _branchId: branchId });
  const fileMapping = createFileMapping(
    resolvedPaths,
    placeholderPaths,
    transformPaths,
    transformFormats,
    settings.locales,
    settings.defaultLocale
  );
  for (const [locale, filesMap] of Object.entries(fileMapping)) {
    const hasNewAsset = Object.entries(filesMap).some(
      ([source, output]) => assets.has(source) && includeFiles.has(output)
    );
    if (!hasNewAsset) continue;

    for (const fileType of ['md', 'mdx'] as const) {
      const fileFormat = CONFIG_FILE_TYPE_TO_FILE_FORMAT[fileType];
      for (const sourcePath of resolvedPaths[fileType] ?? []) {
        const source = getRelative(sourcePath);
        const page = filesMap[source];
        if (!page || includeFiles.has(page) || !fs.existsSync(page)) continue;

        const content = readFileContent(page, fileFormat);
        const entry = entryMap.get(hashStringSync(source));
        const isUnedited =
          entry?.translations[locale]?.postProcessHash ===
          hashStringSync(content);
        pages.push({
          page,
          source,
          fileType,
          content,
          meta:
            entry && isUnedited
              ? {
                  branchId,
                  fileId: entry.fileId,
                  versionId: entry.versionId,
                  locale,
                  fileFormat,
                }
              : undefined,
        });
      }
    }
  }
  return pages;
}

/**
 * Exclude only outputs whose source file was translated into a different format.
 * @param settings - The settings for the project
 * @param includeFiles - The files to include in the post-processing
 * @returns The files to exclude in the post-processing
 */
function filterPostProcessIncludesForFormatTransforms(
  settings: Settings,
  includeFiles?: Set<string>
): Set<string> | undefined {
  if (!includeFiles) return includeFiles;

  const transformedSourcePaths = new Set<string>();
  for (const fileType of SUPPORTED_FILE_EXTENSIONS) {
    if (!hasNonIdentityFileFormatTransformForType(settings, fileType)) continue;

    for (const sourcePath of settings.files.resolvedPaths[fileType] || []) {
      transformedSourcePaths.add(getRelative(sourcePath));
    }
  }
  if (transformedSourcePaths.size === 0) return includeFiles;

  const { resolvedPaths, placeholderPaths, transformPaths, transformFormats } =
    settings.files;
  const fileMapping = createFileMapping(
    resolvedPaths,
    placeholderPaths,
    transformPaths,
    transformFormats,
    settings.locales,
    settings.defaultLocale
  );

  const transformedOutputPaths = new Set<string>();
  for (const localeMapping of Object.values(fileMapping)) {
    for (const [sourcePath, outputPath] of Object.entries(localeMapping)) {
      if (transformedSourcePaths.has(sourcePath)) {
        transformedOutputPaths.add(outputPath);
      }
    }
  }

  return new Set(
    [...includeFiles].filter(
      (filePath) => !transformedOutputPaths.has(filePath)
    )
  );
}
