'use client';

import { GTProvider, type GTProviderProps } from 'gt-react/compat';
import {
  useAppRouterReload,
  type ClientGTProviderProps,
} from '../utils/client-boundary';
import {
  LoadDocument,
  TranslationsScript,
  useTranslationsInHtml,
  type TranslationsInHtml,
} from '../utils/translationsInHtml';

/**
 * Client boundary for the RSC `/compat` GTProvider. Only here can the bundler
 * pick gt-react's client or server-rendering GTProvider.
 */
export function Client_GTProvider({
  supportsLocaleRefresh,
  ...props
}: ClientGTProviderProps<GTProviderProps>) {
  const reload = useAppRouterReload(
    supportsLocaleRefresh,
    props.locale,
    props.translations === undefined
  );
  if (props.translations === undefined) {
    return <GTProviderWithTranslationsInHtml {...props} _reload={reload} />;
  }
  return <GTProvider {...props} _reload={reload} />;
}

function GTProviderWithTranslationsInHtml(
  props: Omit<GTProviderProps, 'translations'>
) {
  const render = ({ translations, json }: TranslationsInHtml) => (
    <>
      <GTProvider {...props} translations={translations} />
      <TranslationsScript locale={props.locale} json={json} />
    </>
  );
  const inHtml = useTranslationsInHtml(props.locale, props);
  if (inHtml === undefined) {
    return <LoadDocument locale={props.locale}>{render}</LoadDocument>;
  }
  return render(inHtml);
}
