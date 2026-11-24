import {
  getI18nConfig,
  sourceOnlyI18nStore,
} from '@generaltranslation/react-core/pure';
import { InternalGTProvider } from '@generaltranslation/react-core/components';
import type { GTProviderProps } from './GTProviderProps';
import { ServerGTProvider } from './ServerGTProvider';

/**
 * Provides GT to the components below it in a server render. Given
 * `translations` it renders them. Without them the browser loads them, so the
 * server renders what the browser renders first: the fallback, as source text.
 */
export function GTProvider(props: GTProviderProps) {
  if (props.translations !== undefined) return <ServerGTProvider {...props} />;
  const { locale, region, enableI18n, fallback } = props;
  return (
    <InternalGTProvider
      locale={getI18nConfig().resolveSupportedLocale(
        typeof locale === 'object' ? [...locale] : locale
      )}
      region={region || undefined}
      enableI18n={enableI18n ?? true}
      translations={{}}
      setLocale={noop}
      setRegion={noop}
      setEnableI18n={noop}
      i18nStore={sourceOnlyI18nStore}
    >
      {/* The browser renders what it keeps for the whole page in this place, and useId() in the fallback counts it. */}
      {null}
      {fallback}
    </InternalGTProvider>
  );
}

const noop = () => undefined;
