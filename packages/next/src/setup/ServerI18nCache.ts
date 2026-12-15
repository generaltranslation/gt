import {
  getReactI18nCache,
  ReactI18nCache,
  type ReactI18nCacheParams,
} from '@generaltranslation/react-core/pure';
import type { Content } from '@generaltranslation/format';
import type { Hash } from 'gt-i18n/internal';

export type ServerI18nCacheParams = ReactI18nCacheParams & {
  segmentHashes?: Readonly<Record<string, readonly Hash[]>>;
};

export class ServerI18nCache extends ReactI18nCache {
  private readonly segments = new Map<string, Set<Hash>>();
  private readonly delegated = new Set<Hash>();

  constructor({ segmentHashes, ...params }: ServerI18nCacheParams) {
    super(params);
    if (!segmentHashes) return;

    const hoisted = new Set(segmentHashes.HOISTED);
    for (const [id, hashes] of Object.entries(segmentHashes)) {
      if (id === 'HOISTED') continue;
      const selected = new Set(hashes.filter((hash) => !hoisted.has(hash)));
      this.segments.set(id, selected);
      for (const hash of selected) this.delegated.add(hash);
    }
  }

  async getSegmentTranslations(
    locale: string,
    segmentId: string
  ): Promise<Record<Hash, Content>> {
    const hashes = this.segments.get(segmentId);
    if (segmentId !== 'HOISTED' && !hashes?.size) return {};

    const catalog = await this.loadTranslations(locale);
    if (segmentId === 'HOISTED' && !this.delegated.size) return catalog;
    return Object.fromEntries(
      Object.entries(catalog).filter(([hash]) =>
        hashes ? hashes.has(hash) : !this.delegated.has(hash)
      )
    );
  }
}

export function getServerI18nCache(): ServerI18nCache {
  // Both Next.js server entry points install this subclass on the React singleton.
  return getReactI18nCache() as ServerI18nCache;
}
