import type { LocaleConfig, CustomMapping } from '@generaltranslation/format';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { GTIntl } from 'generaltranslation/internal';
import type { GTConfig } from 'generaltranslation';
import { getLoadTranslationsType } from '../i18n-cache/utils/getLoadTranslationsType';
import { getTranslationApiType } from '../i18n-cache/utils/getTranslationApiType';
import { validateI18nConfigParams } from './validation';

export type I18nConfigParams = Pick<
  GTConfig,
  | 'defaultLocale'
  | 'locales'
  | 'customMapping'
  | 'timeZone'
  | 'localeMatcher'
  | 'projectId'
  | 'apiKey'
  | 'cacheUrl'
  | 'runtimeUrl'
  | '_disableDevHotReload'
  | '_tagIds'
  | '_versionId'
>;

type RuntimeConfig = Pick<
  I18nConfigParams,
  | 'projectId'
  | 'apiKey'
  | 'runtimeUrl'
  | '_disableDevHotReload'
  | '_tagIds'
  | '_versionId'
>;

export type LocaleCandidates = string | string[] | undefined;

/** A locale as this config names it, which only an I18nConfig makes: what a condition store is given, so input that was never matched does not compile. */
export type ConfiguredLocale = string & {
  readonly __brand: 'ConfiguredLocale';
};

export class I18nConfig extends GTIntl {
  protected runtimeConfig: RuntimeConfig;
  private gtServicesEnabled: boolean;

  constructor(params: I18nConfigParams) {
    const gtServicesEnabled = resolveGTServicesEnabled(params);
    super(getLocaleConfigParams(params, gtServicesEnabled));
    this.runtimeConfig = {
      projectId: params.projectId,
      apiKey: params.apiKey,
      runtimeUrl: params.runtimeUrl,
      _disableDevHotReload: params._disableDevHotReload,
      _tagIds: params._tagIds,
      _versionId: params._versionId,
    };
    this.gtServicesEnabled = gtServicesEnabled;
  }

  getDefaultLocale(): ConfiguredLocale {
    return this.defaultLocale as ConfiguredLocale;
  }

  getLocales(): string[] {
    // A mutable copy of the frozen configured locales.
    return [...this.locales];
  }

  getCustomMapping(): CustomMapping {
    return this.customMapping || {};
  }

  getProjectId(): string | undefined {
    return this.runtimeConfig.projectId;
  }

  getVersionId(): string | undefined {
    return this.runtimeConfig._versionId;
  }

  /** The credentials and endpoint that createGTRuntime() reads. */
  getRuntimeConfig(): Readonly<RuntimeConfig> {
    return this.runtimeConfig;
  }

  determineLocale(locales: LocaleCandidates): ConfiguredLocale | undefined {
    if (locales == null || (Array.isArray(locales) && locales.length === 0)) {
      return undefined;
    }
    return super.determineLocale(locales) as ConfiguredLocale | undefined;
  }

  resolveSupportedLocale(candidates?: LocaleCandidates): ConfiguredLocale {
    return this.determineLocale(candidates) || this.getDefaultLocale();
  }

  resolveLocale(locale: string): ConfiguredLocale {
    const resolvedLocale = this.determineLocale(locale);
    if (!this.isValidLocale(locale) || !resolvedLocale) {
      throw new Error(createInvalidLocaleError(locale));
    }
    return resolvedLocale;
  }

  isGTServicesEnabled(): boolean {
    return this.gtServicesEnabled;
  }
}

function getLocaleConfigParams(
  params: I18nConfigParams,
  gtServicesEnabled: boolean
): LocaleConfig {
  const { defaultLocale, locales = [], customMapping, localeMatcher } = params;
  // The type requires it, but a config from JavaScript or a file can leave it out.
  if (!defaultLocale) throw new Error(missingDefaultLocaleError);

  validateI18nConfigParams(
    {
      ...params,
      defaultLocale,
      locales,
      customMapping,
    },
    gtServicesEnabled
  );

  return {
    defaultLocale,
    locales: Array.from(new Set([defaultLocale, ...locales])),
    customMapping: customMapping || {},
    timeZone: params.timeZone,
    localeMatcher,
  };
}

function resolveGTServicesEnabled(config: I18nConfigParams): boolean {
  return (
    getLoadTranslationsType(config) === 'gt-remote' ||
    getTranslationApiType(config) === 'gt'
  );
}

const missingDefaultLocaleError = createDiagnosticMessage({
  source: 'gt-i18n',
  severity: 'Error',
  whatHappened: 'The config has no defaultLocale',
  why: 'GT assumes no language for your source text',
  fix: 'Add defaultLocale, the locale your source text is written in, to gt.config.json or to the config you pass to initializeGT()',
});

const createInvalidLocaleError = (locale: string) =>
  createDiagnosticMessage({
    source: 'gt-i18n',
    severity: 'Error',
    whatHappened: `Locale "${locale}" is not valid`,
    fix: 'Use a valid BCP 47 locale code or add a custom mapping',
  });
