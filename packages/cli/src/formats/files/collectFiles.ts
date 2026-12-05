import { logErrorAndExit } from '../../console/logging.js';
import {
  Settings,
  SupportedLibraries,
  TranslateFlags,
} from '../../types/index.js';
import { invalidConfigurationError } from '../../console/index.js';
import { aggregateFiles } from './aggregateFiles.js';
import { aggregateInlineTranslations } from '../../translation/stage.js';
import type { FileToUpload, Updates } from 'generaltranslation';
import { hashStringSync } from '../../utils/hash.js';
import { TEMPLATE_FILE_NAME, TEMPLATE_FILE_ID } from '../../utils/constants.js';
import {
  isInlineLibrary,
  Libraries,
  type InlineLibrary,
} from '../../types/libraries.js';
import { shouldPublishGt } from '../../utils/resolvePublish.js';
import { planVueExtraction } from '@generaltranslation/vue-extractor/integration';

/** Resolves the inline runtime that owns this project's shared GTJSON file. */
export function resolveInlineLibrary(
  library: SupportedLibraries,
  projectRoot: string = process.cwd()
): InlineLibrary | undefined {
  const includesVue = planVueExtraction({ library, projectRoot }).handled;
  if (includesVue) return Libraries.GT_VUE;
  return isInlineLibrary(library) ? library : undefined;
}

export async function collectFiles(
  options: TranslateFlags,
  settings: Settings,
  library: SupportedLibraries
): Promise<{
  files: FileToUpload[];
  reactComponents: number;
  inlineLibrary?: InlineLibrary;
  publishMap: Map<string, boolean>;
}> {
  // Aggregate files
  const { files, publishMap } = await aggregateFiles(settings);

  // Parse for React components
  let reactComponents = 0;
  const inlineLibrary = resolveInlineLibrary(library);
  const extractionLibrary = isInlineLibrary(library)
    ? library
    : inlineLibrary === Libraries.GT_VUE
      ? Libraries.GT_VUE
      : undefined;
  if (extractionLibrary) {
    const updates = await aggregateInlineTranslations(
      options,
      settings,
      extractionLibrary
    );
    if (updates.length > 0) {
      if (!settings.publish && !settings.files?.placeholderPaths.gt) {
        logErrorAndExit(invalidConfigurationError);
      }
      // Convert updates to a file object
      const fileData: Record<string, Updates[number]['source']> = {};
      const fileMetadata: Record<string, unknown> = {};
      const sharedKeys = new Set<string>();
      // Convert updates to the proper data format
      for (const update of updates) {
        const { source, metadata, dataFormat } = update;
        metadata.dataFormat = dataFormat; // add the data format to the metadata
        // Materialize effective requiresReview into component metadata:
        // the explicit prop wins; otherwise inherit the top-level config
        // default. Only the explicit prop is part of component hashes — the
        // effective flag here is what the platform filters serving on.
        // Uploaded metadata uses the platform's canonical snake_case key;
        // camelCase requiresReview stays client-internal (props + hashing).
        // An explicit prop (true or false) is always materialized; without
        // one, only a true config default is — a false/absent default means
        // the key is omitted entirely, matching pre-feature metadata.
        const effectiveRequiresReview =
          metadata.requiresReview !== undefined
            ? metadata.requiresReview
            : settings.requiresReview
              ? true
              : undefined;
        delete metadata.requiresReview;
        if (effectiveRequiresReview !== undefined) {
          metadata.requires_review = effectiveRequiresReview;
        }
        const { hash } = metadata;
        if (hash) {
          fileData[hash] = source;
          // A dictionary entry and a message with the same text share a hash; keep the metadata of both.
          if (fileMetadata[hash]) sharedKeys.add(hash);
          fileMetadata[hash] = {
            ...(fileMetadata[hash] as Record<string, unknown>),
            ...metadata,
          };
        }
      }
      reactComponents = updates.length;
      // Version identity includes which components effectively require
      // review, so config-only review changes produce a new source version,
      // and the id of each entry that several updates share, so adding a
      // dictionary entry with the text of a message uploads its id. Without
      // either this reduces to the legacy key-only hash, keeping existing
      // projects' version IDs stable.
      const sortedKeys = Object.keys(fileData).sort();
      const reviewRequiredKeys = sortedKeys.filter(
        (key) =>
          (fileMetadata[key] as { requires_review?: boolean })
            ?.requires_review === true
      );
      const sharedIds = sortedKeys
        .filter((key) => sharedKeys.has(key))
        .map((key) => [key, (fileMetadata[key] as { id?: string }).id ?? null]);
      let versionSource = JSON.stringify(sortedKeys);
      if (reviewRequiredKeys.length) {
        versionSource +=
          '\u0000requiresReview\u0000' + JSON.stringify(reviewRequiredKeys);
      }
      if (sharedIds.length) {
        versionSource += '\u0000shared\u0000' + JSON.stringify(sharedIds);
      }
      const versionId = hashStringSync(versionSource);
      files.push({
        fileName: TEMPLATE_FILE_NAME,
        content: JSON.stringify(fileData),
        fileFormat: 'GTJSON',
        formatMetadata: fileMetadata,
        fileId: TEMPLATE_FILE_ID,
        versionId,
        locale: settings.defaultLocale,
      } satisfies FileToUpload);
      // Only add GT JSON to publishMap if there's an explicit publish config
      const gtPublishValue = shouldPublishGt(settings);
      if (gtPublishValue !== undefined) {
        publishMap.set(TEMPLATE_FILE_ID, gtPublishValue);
      }
    }
  }
  return { files, reactComponents, inlineLibrary, publishMap };
}
