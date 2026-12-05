import { createGtNextDiagnostic } from './diagnostics';

export const createWithGTStaticPropsClientError = () =>
  createGtNextDiagnostic({
    severity: 'Error',
    whatHappened: 'withGTStaticProps() cannot run in the browser',
    why: 'static props are generated on the server by the Pages Router',
    fix: 'Export withGTStaticProps() from a Pages Router page module',
  });

export const translationsNotInHtmlWarning = createGtNextDiagnostic({
  severity: 'Warning',
  whatHappened:
    'experimentalTranslationsInHtml found no translations in this document',
  why: '<GTProvider> was not server rendered, so it rendered source text',
  fix: 'Render <GTProvider> from gt-next during server rendering, or turn off experimentalTranslationsInHtml',
});
