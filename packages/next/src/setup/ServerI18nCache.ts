import {
  getReactI18nCache,
  ReactI18nCache,
  type ReactI18nCacheParams,
} from '@generaltranslation/react-core/pure';
import type { Content } from '@generaltranslation/format';
import { getI18nConfig, type Hash, type LocaleKey } from 'gt-i18n/internal';
import { createGtNextDiagnostic } from '../errors/diagnostics';
import type { SegmentId } from '../utils/types';
import {
  loadSegmentTranslations as loadGeneratedSegments,
  type SegmentTranslations,
} from './loadSegmentTranslations';

type SegmentLoader = typeof loadGeneratedSegments;

export type ServerI18nCacheParams = ReactI18nCacheParams & {
  loadSegmentTranslations?: SegmentLoader;
};

export class ServerI18nCache extends ReactI18nCache {
  private readonly segmentsByLocale = new Map<
    LocaleKey,
    Promise<SegmentTranslations | undefined>
  >();
  private readonly loadSegmentTranslations: SegmentLoader;

  constructor({
    loadSegmentTranslations = loadGeneratedSegments,
    ...params
  }: ServerI18nCacheParams) {
    super(params);
    this.loadSegmentTranslations = loadSegmentTranslations;
  }

  async getSegmentTranslations(
    locale: LocaleKey,
    segmentId: SegmentId
  ): Promise<Readonly<Record<Hash, Content>>> {
    let pending = this.segmentsByLocale.get(locale);
    if (!pending) {
      const config = getI18nConfig();
      if (
        !config.locales.includes(locale) ||
        !config.requiresTranslation({ locale })
      )
        return {};
      pending = this.loadSegmentTranslations(locale).catch((error) => {
        this.segmentsByLocale.delete(locale);
        throw error;
      });
      this.segmentsByLocale.set(locale, pending);
    }

    const segments = await pending;
    if (segments === undefined) {
      return segmentId === 'HOISTED' ? this.loadTranslations(locale) : {};
    }
    // Only own keys name segments, including IDs such as "constructor".
    return Object.hasOwn(segments, segmentId) ? segments[segmentId]! : {};
  }
}

// The SSR and RSC bundles can each have their own copy of the constructor.
function isServerI18nCache(cache: ReactI18nCache): cache is ServerI18nCache {
  return (
    'getSegmentTranslations' in cache &&
    typeof cache.getSegmentTranslations === 'function'
  );
}

export function getServerI18nCache(): ServerI18nCache {
  const cache = getReactI18nCache();
  if (isServerI18nCache(cache)) return cache;
  throw new Error(
    createGtNextDiagnostic({
      severity: 'Error',
      whatHappened:
        'The active translation cache does not support GTSegment lookups',
      fix: 'Initialize GT through gt-next before using segment IDs',
    })
  );
}
