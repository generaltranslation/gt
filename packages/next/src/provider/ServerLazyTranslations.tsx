import { getReactI18nCache } from '@generaltranslation/react-core/pure';
import { getI18nConfig } from 'gt-i18n/internal';
import type { ReactNode } from 'react';
import { use } from '../utils/use';
import { GTLazyTranslations, useProvider } from './GTLazyTranslations';

export function ServerLazyTranslations({ children }: { children?: ReactNode }) {
  const { locale, getServerCatalog } = useProvider();
  const catalog =
    getServerCatalog && getI18nConfig().requiresTranslation({ locale })
      ? use(
          getServerCatalog(() =>
            getReactI18nCache().loadCompleteTranslations(locale)
          )
        )
      : {};
  return (
    <GTLazyTranslations serverCatalog={catalog}>{children}</GTLazyTranslations>
  );
}
