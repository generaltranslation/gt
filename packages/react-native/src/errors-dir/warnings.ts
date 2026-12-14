import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
  libraryDefaultLocale,
} from 'generaltranslation/internal';
import { PACKAGE_NAME } from './constants';

export const resolveLocalesFailedWarning = createDiagnosticMessage({
  source: PACKAGE_NAME,
  severity: 'Warning',
  whatHappened: 'Locales for the polyfill could not be resolved',
  fix: 'Provide locales directly, pass your GT Config to the plugin, or provide the path to your GT Config file',
  wayOut: `The library will fall back to ${libraryDefaultLocale}`,
});

export const couldNotLocateConfigWarning = (filePath: string) =>
  createDiagnosticMessage({
    source: PACKAGE_NAME,
    severity: 'Warning',
    whatHappened: `GT Config could not be found at ${filePath}`,
    fix: 'Check the path or pass locales directly to the plugin',
  });

export const invalidLocalesWarning = (invalidLocales: string[]) =>
  createDiagnosticMessage({
    source: PACKAGE_NAME,
    severity: 'Warning',
    whatHappened: 'GT Config contains invalid locales',
    fix: 'Use valid BCP 47 locale codes or add custom mappings',
    details: invalidLocales,
  });

export const ssrUnsupportedWarning = createDiagnosticMessage({
  source: PACKAGE_NAME,
  severity: 'Warning',
  whatHappened: 'Server-side environments are not explicitly supported',
  wayOut: 'Some features may not work as expected',
});

export const overTheAirTranslationsUnavailableWarning = createDiagnosticMessage(
  {
    source: PACKAGE_NAME,
    severity: 'Warning',
    whatHappened: 'Over-the-air translations are off',
    why: 'they need projectId, loadTranslations, a cacheUrl that is not null, and a native app rebuilt with this gt-react-native version',
    wayOut: 'Translations load as they would without overTheAirTranslations',
  }
);

export const noPublishedTranslationsWarning = (url: string) =>
  createDiagnosticMessage({
    source: PACKAGE_NAME,
    severity: 'Warning',
    whatHappened: 'The CDN returned no translations for over-the-air updates',
    why: 'the project has the CDN off, has no published translations for the locale on this branch, or the CDN failed',
    fix: 'Enable the CDN for the project and publish its translations',
    wayOut: 'The app keeps its current translations',
    details: url,
  });

export const overTheAirTranslationsFailedWarning = (error: unknown) =>
  createDiagnosticMessage({
    source: PACKAGE_NAME,
    severity: 'Warning',
    whatHappened: 'Over-the-air translations could not be updated',
    wayOut:
      'The app keeps its current translations and tries again on the next launch',
    details: formatDiagnosticErrorDetails(error),
  });
