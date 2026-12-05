import {
  GTProvider as BrowserGTProvider,
  type SharedGTProviderProps,
} from 'gt-react';
import Router from 'next/router';

function routeToLocale({ locale }: { locale: string }) {
  if (locale === Router.locale) {
    globalThis.location.reload();
    return;
  }
  void Router.push(
    { pathname: Router.pathname, query: Router.query },
    Router.asPath,
    { locale }
  );
}

function I18nRoutingGTProvider(props: SharedGTProviderProps) {
  return <BrowserGTProvider {...props} _reload={routeToLocale} />;
}

// Next.js internationalized routing keeps the locale in the URL, so a reload cannot change it.
export const GTProvider =
  process.env._GENERALTRANSLATION_NEXT_I18N_ROUTING === 'true'
    ? I18nRoutingGTProvider
    : BrowserGTProvider;
