// ---- ERRORS ---- //

import {
  createGtNextDiagnostic,
  createGtNextPluginDiagnostic,
} from './diagnostics';
import { BABEL_PLUGIN_SUPPORT, SWC_PLUGIN_SUPPORT } from '../plugin/constants';

export const createUnresolvedNextVersionError = (error: Error) =>
  createGtNextDiagnostic({
    severity: 'Error',
    whatHappened: 'The installed Next.js version could not be resolved',
    fix: 'Check that next is installed in this project',
    details: error.message,
  });

export const createUnresolvedReactVersionError = (error: Error) =>
  createGtNextDiagnostic({
    severity: 'Error',
    whatHappened: 'The installed React version could not be resolved',
    fix: 'Check that react is installed in this project',
    details: error.message,
  });

export const unresolvedLoadDictionaryBuildError = (path: string) =>
  createGtNextDiagnostic({
    severity: 'Error',
    whatHappened: `The file defining loadDictionary() could not be resolved at ${path}`,
    fix: 'Check the configured path and try again',
  });

export const unresolvedLoadTranslationsBuildError = (path: string) =>
  createGtNextDiagnostic({
    severity: 'Error',
    whatHappened: `The file defining loadTranslations() could not be resolved at ${path}`,
    fix: 'Check the configured path and try again',
  });

export const missingDefaultLocaleBuildError = createGtNextPluginDiagnostic({
  severity: 'Error',
  whatHappened: 'The config has no defaultLocale',
  why: 'GT assumes no language for your source text',
  fix: 'Add defaultLocale, the locale your source text is written in, to gt.config.json or to the options of withGTConfig()',
});

export const conflictingConfigurationBuildError = (conflicts: string[]) =>
  `gt-next Error: Conflicting configuration${
    conflicts.length > 1 ? 's' : ''
  } detected. Resolve the following conflicts before building your app:\n${conflicts.join(
    '\n'
  )}`;

export const typesFileError = createGtNextDiagnostic({
  severity: 'Error',
  whatHappened: 'A types-only entry point was executed at runtime',
  fix: 'Import from the appropriate gt-next runtime entry point instead',
});

export const invalidLocalesError = (locales: string[]) =>
  createGtNextDiagnostic({
    severity: 'Error',
    whatHappened: 'Invalid locale codes in your configuration',
    fix: 'Specify a list of valid locales or use "customMapping" to define aliases for the invalid locales',
    details: locales,
  });

export const invalidCanonicalLocalesError = (locales: string[]) =>
  createGtNextDiagnostic({
    severity: 'Error',
    whatHappened: 'Invalid canonical locale codes in your configuration',
    fix: 'Use valid BCP 47 locale codes before starting translation',
    details: locales,
  });

export const createProjectIdMismatchError = (
  configured: string,
  environment: string
) =>
  createGtNextPluginDiagnostic({
    severity: 'Error',
    whatHappened: 'The project IDs do not match',
    details: [
      `gt.config.json or withGTConfig(): ${configured}`,
      `GT_PROJECT_ID: ${environment}`,
    ],
    fix: 'Use the same project ID in both, or remove one of them',
  });

// ---- WARNINGS ---- //

export const createBadFilepathWarning = (filename: string, dir: string[]) =>
  createGtNextDiagnostic({
    whatHappened: `${filename} was found in ${dir.join(' or ')}, which is not supported`,
    fix: 'Move it to your project root so gt-next can load it',
  });

export const projectIdMissingWarn = createGtNextDiagnostic({
  whatHappened: 'Runtime translation needs a project ID',
  fix: 'Set GT_PROJECT_ID in your environment or pass projectId to withGTConfig()',
  docsUrl: 'https://generaltranslation.com/dashboard',
});

export const APIKeyMissingWarn = createGtNextPluginDiagnostic({
  whatHappened: 'Runtime translation needs an API key',
  fix: 'Set GT_API_KEY in your environment (run `npx gt init` to create one), or set runtimeUrl to an empty string to disable runtime translation',
});

export const standardizedCanonicalLocalesWarning = (locales: string[]) =>
  `gt-next: The following canonical locales were standardized: ${locales.join(', ')}. Use the standardized codes in your config to avoid this warning.`;

export const createNextI18nConfigMismatchWarning = (details: string[]) =>
  createGtNextPluginDiagnostic({
    severity: 'Warning',
    whatHappened:
      'Next.js internationalized routing does not match the GT config file',
    why: 'Next.js may select a locale that GT is not configured to translate',
    fix: 'Use the same defaultLocale and locales values in both configurations',
    details,
  });

export const createGTCompilerUnresolvedWarning = (type: 'babel' | 'swc') =>
  createGtNextPluginDiagnostic({
    whatHappened: `The GT ${type} compiler could not be resolved`,
    wayOut: 'Skipping compiler optimizations',
  });

export const autoJsxInjectionCompilerWarning = createGtNextPluginDiagnostic({
  severity: 'Warning',
  whatHappened: 'Automatic JSX injection requires the GT webpack compiler',
  wayOut: 'Automatic JSX injection will be skipped',
  fix: "Set experimentalCompilerOptions.type to 'babel' in withGTConfig() and build with webpack",
});

export const splitTranslationsCompilerWarning = createGtNextPluginDiagnostic({
  severity: 'Warning',
  whatHappened:
    'experimentalSplitTranslations reads the hashes the GT SWC plugin writes, and this build does not run it with compileTimeHash',
  wayOut: 'Client components are sent every translation, as without the option',
  fix: `Set experimentalCompilerOptions.type in withGTConfig() to 'swc', which needs next@${SWC_PLUGIN_SUPPORT} or newer, and leave compileTimeHash on`,
});

export const unreadableSourceMapWarning = (file: string) =>
  createGtNextPluginDiagnostic({
    severity: 'Warning',
    whatHappened: `The source map in ${file} could not be read`,
    wayOut:
      'experimentalSplitTranslations filled the code and left the source map as it was',
  });

export const nextInternalUnavailableWarning = (id: string) =>
  createGtNextPluginDiagnostic({
    severity: 'Warning',
    whatHappened: `experimentalSplitTranslations could not load ${id} from this version of Next.js`,
    wayOut:
      'Translations are sent from the root layout instead of with each page',
  });

export const unreadableClientReferenceManifestWarning = (file: string) =>
  createGtNextPluginDiagnostic({
    severity: 'Warning',
    whatHappened: `experimentalSplitTranslations could not read which chunks each page loads from the client reference manifest ${file}`,
    wayOut:
      'Translations are sent from the root layout instead of with each page',
  });

export const invalidSegmentPropsError = createGtNextDiagnostic({
  severity: 'Error',
  whatHappened: 'GTSegment needs exactly one translation source',
  fix: 'Pass translations={catalog}, experimentalScope="route" or experimentalScope="root"',
});

export const segmentConfigError = createGtNextDiagnostic({
  severity: 'Error',
  whatHappened:
    'GTSegment received experimentalScope without segment splitting enabled',
  fix: "Set experimentalSplitTranslations to 'segments' in withGTConfig or supply translations={catalog} instead",
});

export const rootSegmentError = createGtNextDiagnostic({
  severity: 'Error',
  whatHappened: 'The root translations need exactly one sender',
  fix: 'Render <GTProvider> without a root segment, or give <GTProvider disableProviderStreaming> a single direct <GTSegment experimentalScope="root"> child',
});

export const unmarkedRouteSegmentWarning = createGtNextDiagnostic({
  severity: 'Warning',
  whatHappened:
    'A GTSegment with experimentalScope="route" has no compiler marker',
  wayOut:
    'Its client components inherit translations from an enclosing layout or the root',
  fix: 'In a production Turbopack build, return the segment directly and unconditionally from the default server page or non-root layout',
});

export const splitTranslationsProviderStreamingWarning = createGtNextDiagnostic(
  {
    severity: 'Warning',
    whatHappened:
      'GTProvider sends client components none of the translations that experimentalSplitTranslations left for the root layout',
    why: 'disableProviderStreaming is set on a GTProvider in a build with experimentalSplitTranslations',
    fix: 'Use either disableProviderStreaming or experimentalSplitTranslations, not both',
  }
);

export const runtimeHashedClientTWarning = (file: string) =>
  createGtNextPluginDiagnostic({
    severity: 'Warning',
    whatHappened: `experimentalSplitTranslations sends client components every translation in this build`,
    why: `${file} holds a <T> that is hashed when it renders, which can match any translation`,
    fix: 'Keep <Derive>, derive() and autoderived content out of the <T> of client components',
  });

export const customGetLocaleUnresolvedWarning = createGtNextDiagnostic({
  whatHappened: 'Custom getLocale() could not be resolved',
  wayOut: 'gt-next will fall back to default locale detection',
  fix: 'Export a getLocale() function from the configured request file',
});

export const createGTCompilerUnavailableWarning = (type: 'babel' | 'swc') =>
  type === 'swc'
    ? createGtNextPluginDiagnostic({
        severity: 'Warning',
        whatHappened: `The GT SWC compiler requires next@${SWC_PLUGIN_SUPPORT} or newer`,
        wayOut: 'Compiler optimizations are skipped for this build',
        fix: `Update Next.js to ${SWC_PLUGIN_SUPPORT} or newer, or set experimentalCompilerOptions: { type: 'babel' }`,
      })
    : `gt-next (plugin): The GT babel compiler requires react@${BABEL_PLUGIN_SUPPORT} or newer. Skipping compiler optimizations.`;

export const babelCompilerTurbopackUnavailableWarning =
  `gt-next (plugin): The GT babel compiler is not compatible with Turbopack. ` +
  `To use compiler optimizations with Turbopack, set experimentalCompilerOptions: { type: 'swc' }.`;
