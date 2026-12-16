import { getReactI18nCache } from '@generaltranslation/react-core/pure';
import { useLocale } from 'gt-react';
import type { ReactNode } from 'react';
import { use } from '../utils/use';
import { GTLazyTranslations } from './GTLazyTranslations';

export function ServerLazyTranslations({ children }: { children?: ReactNode }) {
  const locale = useLocale();
  const cache = getReactI18nCache();
  const catalog =
    cache.getLoadedTranslations(locale) ??
    use(
      cache
        .ensureTranslations(locale)
        .then(() => cache.getLoadedTranslations(locale) ?? {})
    );
  return (
    <GTLazyTranslations serverCatalog={catalog}>{children}</GTLazyTranslations>
  );
}
