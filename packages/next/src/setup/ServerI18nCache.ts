import {
  getReactI18nCache,
  ReactI18nCache,
  type ReactI18nCacheParams,
} from '@generaltranslation/react-core/pure';
import { getI18nConfig, type LocaleKey } from 'gt-i18n/internal';
import { createGtNextDiagnostic } from '../errors/diagnostics';
import type { SegmentId } from '../utils/types';
import {
  loadSegmentTranslations as loadGeneratedSegments,
  type SegmentTranslations,
} from './loadSegmentTranslations';

type SegmentLoader = typeof loadGeneratedSegments;
type SegmentTable = SegmentTranslations[SegmentId];
type FallbackSegments = Readonly<Record<SegmentId, Promise<SegmentTable>>>;

// Loading the full locale copies it, so only the explicit root segment should request it.
function fallbackSegments(
  cache: ReactI18nCache,
  locale: LocaleKey
): FallbackSegments {
  let snapshot: Promise<SegmentTable> | undefined;
  let version: object | undefined;
  return {
    get HOISTED() {
      if (version && version !== cache.getCachedTranslationsVersion(locale)) {
        snapshot = undefined;
        version = undefined;
      }
      return (snapshot ??= cache.loadTranslations(locale).finally(() => {
        version = cache.getCachedTranslationsVersion(locale);
        if (!version) snapshot = undefined;
      }));
    },
  };
}

export type ServerI18nCacheParams = ReactI18nCacheParams & {
  loadSegmentTranslations?: SegmentLoader;
};

export class ServerI18nCache extends ReactI18nCache {
  private readonly segmentsByLocale = new Map<
    LocaleKey,
    Promise<SegmentTranslations | FallbackSegments>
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
  ): Promise<SegmentTable> {
    let pending = this.segmentsByLocale.get(locale);
    if (!pending) {
      if (!getI18nConfig().requiresTranslation({ locale })) return {};
      pending = this.loadSegmentTranslations(locale)
        .then((segments) => segments ?? fallbackSegments(this, locale))
        .catch((error) => {
          this.segmentsByLocale.delete(locale);
          throw error;
        });
      this.segmentsByLocale.set(locale, pending);
    }

    const segments = await pending;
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
