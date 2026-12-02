import { getI18nConfig } from '@generaltranslation/react-core/pure';
import {
  SelfLoadingGTProvider,
  type ConditionStorage,
} from '@generaltranslation/react-core/components';
import {
  useEnableI18n,
  useLocale,
  useLocaleDirection,
} from '@generaltranslation/react-core/hooks';
import { useLayoutEffect } from 'react';
import { getCookieValue, setCookieValue } from '../condition-store/cookies';
import { readBrowserLocale } from '../condition-store/readBrowserLocale';
import { BrowserGTProvider } from './BrowserGTProvider';
import type { GTProviderProps } from './GTProviderProps';

/**
 * Provides GT to the components below it in a browser. Given `translations`,
 * as a server-rendered app gives it, it renders them at once. Without them it
 * loads each locale's translations itself and changes locale in place.
 */
export function GTProvider(props: GTProviderProps) {
  if (props.translations !== undefined) return <BrowserGTProvider {...props} />;
  const { children, translations: _translations, ...selfLoadingProps } = props;
  return (
    <SelfLoadingGTProvider
      {...selfLoadingProps}
      storage={cookieStorage}
      whenOutermost={<HtmlLocale />}
    >
      {children}
    </SelfLoadingGTProvider>
  );
}

/** What the visitor chose is kept in the cookies a server-rendered app reads. */
const cookieStorage: ConditionStorage = {
  readLocale: readBrowserLocale,
  get: (cookieName) => getCookieValue({ cookieName }),
  set: (cookieName, value) => setCookieValue({ cookieName, value }),
};

/** Keeps `<html lang dir>` on the locale on screen: no server sets them here. */
function HtmlLocale() {
  const chosenLocale = useLocale();
  // With i18n off the page shows source text, whatever locale is chosen.
  const locale = useEnableI18n()
    ? chosenLocale
    : getI18nConfig().getDefaultLocale();
  const direction = useLocaleDirection(locale);
  // Before the browser paints, so no frame shows the new locale's text under the old language and direction.
  useLayoutEffect(() => {
    document.documentElement.lang =
      getI18nConfig().resolveCanonicalLocale(locale);
    document.documentElement.dir = direction;
  }, [locale, direction]);
  return null;
}
