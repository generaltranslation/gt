import type { ProjectHandle } from 'generaltranslation';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import { logger } from '../console/logger.js';
import { TEMPLATE_FILE_ID } from '../utils/constants.js';
import type { LegacyCatalog } from './migrateCatalog.js';

const createUnreadableTranslationWarning = (locale: string, details?: string) =>
  createDiagnosticMessage({
    source: 'gt',
    severity: 'Warning',
    whatHappened: `The previous ${locale} translation could not be read, so none of it is carried over`,
    ...(details && { details: [details] }),
  });

export type LegacyVersion = { versionId: string; branchId?: string };

/** Downloads a version's GTJSON source and translations, or undefined when the version has no source. */
export async function downloadLegacyCatalog(
  project: Pick<ProjectHandle, 'queryFilesContent' | 'fetchFileDownload'>,
  { versionId, branchId }: LegacyVersion,
  locales: string[]
): Promise<LegacyCatalog | undefined> {
  const selector = {
    fileId: TEMPLATE_FILE_ID,
    versionId,
    ...(branchId && { branchId }),
  };
  const { results } = await project.queryFilesContent([
    selector,
    ...locales.map((locale) => ({ ...selector, locale })),
  ]);
  const [source, ...translations] = results;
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
  const sourceContent = await read(source);
  const sourceData =
    sourceContent === undefined ? undefined : parseGtJson(sourceContent);
  if (sourceData === undefined) return undefined;
  const catalog: LegacyCatalog = { source: sourceData, translations: {} };
  for (const [index, result] of translations.entries()) {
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
      continue;
    }
    if (content === undefined) continue;
    const data = parseGtJson(content);
    if (data === undefined) {
      logger.warn(createUnreadableTranslationWarning(locale));
    } else {
      catalog.translations[locale] = data;
    }
  }
  return catalog;
}

/** Reads GTJSON content, flat or wrapped as `{ type: 'GTJSON', data }`, or undefined when it is not a JSON object. */
export function parseGtJson(
  content: string
): Record<string, unknown> | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return undefined;
  }
  if (!isRecord(parsed)) return undefined;
  if (parsed.type === 'GTJSON') {
    return isRecord(parsed.data) ? parsed.data : undefined;
  }
  return parsed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
