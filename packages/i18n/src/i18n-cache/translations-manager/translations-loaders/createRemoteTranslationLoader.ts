import {
  resolveCanonicalLocale,
  standardizeLocale,
} from '@generaltranslation/format';
import { TranslationsLoader } from './types';
import { defaultCacheUrl } from 'generaltranslation/internal';
import { Translation } from '../utils/types/translation-data';
import type { CustomMapping } from '@generaltranslation/format/types';

/**
 * Parameters for the createRemoteTranslationLoader function
 * @param cacheUrl - The cache url
 * @param projectId - The project id
 * @param _versionId - The version id
 * @param _branchId - The branch id
 */
export type CreateRemoteTranslationLoaderParams = {
  cacheUrl?: string;
  projectId: string;
  _versionId?: string;
  _branchId?: string;
  customMapping?: CustomMapping;
};

/**
 * Creates a translations loader function that loads translations from a remote store (CDN or other)
 * @param params - The parameters for the createRemoteTranslationLoader function
 * @returns A translations loader function
 *
 * TODO: validate projectId, cacheUrl, _versionId, _branchId
 */
export function createRemoteTranslationLoader(
  params: CreateRemoteTranslationLoaderParams
): TranslationsLoader {
  return async (locale: string) => {
    const url = getRemoteTranslationsUrl(params, locale);
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to load translations from ${url}`);
    }
    return (await response.json()) as Record<string, Translation>;
  };
}

/**
 * The URL of a locale's translations file in a remote store (CDN or other)
 */
export function getRemoteTranslationsUrl(
  {
    cacheUrl = defaultCacheUrl,
    projectId,
    _versionId,
    _branchId,
    customMapping,
  }: CreateRemoteTranslationLoaderParams,
  locale: string
): string {
  const canonicalLocale = standardizeLocale(
    resolveCanonicalLocale(locale, customMapping)
  );
  const versionIdSegment = _versionId ? `/${_versionId}` : '';
  const branchIdQuery = _branchId ? `?branchId=${_branchId}` : '';
  return `${cacheUrl}/${projectId}/${canonicalLocale}${versionIdSegment}${branchIdQuery}`;
}
