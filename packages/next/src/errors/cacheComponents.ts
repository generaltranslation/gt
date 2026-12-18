import { createGtNextDiagnostic } from './diagnostics';

// ---- WARNINGS ---- //
export const cacheComponentsMissingGetLocaleWarning = createGtNextDiagnostic({
  whatHappened:
    'cacheComponents is enabled, but custom getLocale() is not configured',
  wayOut:
    'cacheComponents requires explicit request functions because request values cannot be inferred safely during prerendering',
  fix: 'Add a getLocale.ts file, or configure getLocalePath',
});

export const cacheComponentsNonLocalTranslationsWarning =
  createGtNextDiagnostic({
    severity: 'Warning',
    whatHappened:
      'cacheComponents is enabled, but translations are not stored locally',
    wayOut: 'Prerendering may fail',
    fix: 'Store translations locally before building cached pages',
    docsUrl: 'https://generaltranslation.com/en-US/docs/next/guides/local-tx',
  });

export const cacheComponentsMissingLoadTranslationsError =
  createGtNextDiagnostic({
    severity: 'Error',
    whatHappened:
      'cacheComponents is enabled, but custom loadTranslations() is not configured',
    wayOut:
      'gt-next cannot safely use the default remote translation loader with Cache Components',
    fix: 'Add a loadTranslations.ts file, or configure loadTranslationsPath, and mark any dynamic loading with "use cache"',
  });

export const cacheComponentsDevHotReloadDisabledWarning =
  createGtNextDiagnostic({
    severity: 'Warning',
    whatHappened:
      'cacheComponents is enabled, so development runtime translation hot reload has been disabled',
    why: 'development runtime translation performs dynamic requests that are not allowed with Cache Components',
    fix: 'Use local translations, or disable cacheComponents while using development runtime translation hot reload',
  });
