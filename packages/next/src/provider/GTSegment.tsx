import type { Content } from '@generaltranslation/format';
import { getReactI18nCache } from '@generaltranslation/react-core/pure';
import { getI18nConfig } from 'gt-i18n/internal';
import { getLocale } from '../request/getLocale';
import type { GTSegmentProps, ServerGTSegmentProps } from '../utils/types';
import { Client_GTSegment } from '../utils/client-boundary';
import { segmentCatalogs } from './gt-segment-catalogs';

const delegated = /* @__PURE__ */ new Set(
  Object.values(segmentCatalogs).flat()
);

async function loadSegment(locale: string, scope: string) {
  const hashes = segmentCatalogs[scope];
  if (scope !== 'root' && !hashes?.length) return {};
  if (!getI18nConfig().requiresTranslation({ locale })) return {};
  const cache = getReactI18nCache();
  const translations: GTSegmentProps['translations'] = {};
  // The root retains even hashes missing from the build's extraction.
  if (scope === 'root') {
    const catalog = await cache.loadTranslations(locale);
    if (!delegated.size) return catalog;
    for (const key in catalog) {
      if (!delegated.has(key)) translations[key] = catalog[key]!;
    }
  } else if (hashes) {
    // An explicit hash bypasses source hashing and avoids copying the full catalog for each nested segment.
    const lookup = await cache.getLookupTranslation(locale);
    for (const key of hashes) {
      const value = lookup<Content>('', { $_hash: key, $format: 'JSX' });
      if (value !== undefined) translations[key] = value;
    }
  }
  return translations;
}

export async function GTSegment({
  translations,
  experimentalScope,
  children,
}: ServerGTSegmentProps) {
  const locale = await getLocale();
  return (
    <Client_GTSegment
      locale={locale}
      translations={
        experimentalScope
          ? await loadSegment(locale, experimentalScope)
          : translations
      }
    >
      {children}
    </Client_GTSegment>
  );
}
