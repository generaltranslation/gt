import type { ProjectHandle } from 'generaltranslation';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import { logger } from '../console/logger.js';
import { TEMPLATE_FILE_ID } from '../utils/constants.js';
import type { LegacyTranslations } from './migrateCatalog.js';

const createUnreadableTranslationWarning = (locale: string, details?: string) =>
  createDiagnosticMessage({
    source: 'gt',
    severity: 'Warning',
    whatHappened: `The previous ${locale} translation could not be read, so none of it is carried over`,
    ...(details && { details: [details] }),
  });

export type LegacyVersion = { versionId: string; branchId?: string };

/** Downloads a version's translations, leaving out a locale that has none ready, and the branch the API read them from. */
export async function downloadLegacyTranslations(
  project: Pick<ProjectHandle, 'queryFilesContent' | 'fetchFileDownload'>,
  { versionId, branchId }: LegacyVersion,
  locales: string[]
): Promise<{ translations: LegacyTranslations; branchId?: string }> {
  const selector = {
    fileId: TEMPLATE_FILE_ID,
    versionId,
    ...(branchId && { branchId }),
  };
  const { results } = await project.queryFilesContent(
    locales.map((locale) => ({ ...selector, locale }))
  );
  const read = async (result: (typeof results)[number] | undefined) => {
    if (result?.status !== 'ready') return undefined;
    if (typeof result.data === 'string') return result.data;
    // A file too large to return inline comes as a download link.
    if (result.downloadUrl) {
      return new Response(
        await project.fetchFileDownload(result.downloadUrl)
      ).text();
    }
    return undefined;
  };
  // Keyed by locales from settings, so without a prototype.
  const translations: LegacyTranslations = Object.create(null);
  await Promise.all(
    results.map(async (result, index) => {
      // The results follow the request, one translation per locale.
      const locale = locales[index]!;
      let content: string | undefined;
      try {
        content = await read(result);
      } catch (error) {
        logger.warn(
          createUnreadableTranslationWarning(
            locale,
            formatDiagnosticErrorDetails(error)
          )
        );
        return;
      }
      if (content !== undefined) {
        translations[locale] = parseGtJson(content);
      }
    })
  );
  return {
    translations,
    branchId: results.find((result) => result.branchId)?.branchId,
  };
}

/** Reads GTJSON content, flat or wrapped as `{ type: 'GTJSON', data }`. */
export function parseGtJson(content: string): Record<string, unknown> {
  const parsed = JSON.parse(content) as Record<string, unknown>;
  return parsed?.type === 'GTJSON'
    ? (parsed.data as Record<string, unknown>)
    : parsed;
}
