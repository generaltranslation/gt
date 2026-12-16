import {
  _formatCurrency,
  _formatDateTime,
  _formatList,
  _formatListToParts,
  _formatNum,
  _formatRelativeTime,
  _selectRelativeTimeUnit,
  type CurrencyFormatOptions,
} from '../formatting/format';
import {
  formatMessageTree,
  type FormatMessageTreeOptions,
  type MessagePlainValue,
  type MessageTree,
  type MessageValues,
} from '@generaltranslation/icu';
import { intlCache } from '../cache/IntlCache';
import {
  _prepareApprovedLocales,
  type ApprovedLocales,
} from '../locales/approvedLocales';
import { _requiresTranslationWithScope } from '../locales/requiresTranslation';
import { _determineLocale, type MatchLocale } from '../locales/determineLocale';
import { _isSameLanguage } from '../locales/isSameLanguage';
import { _getLocaleProperties } from '../locales/getLocaleProperties';
import { _getLocaleEmoji } from '../locales/getLocaleEmoji';
import { _isValidLocale, _standardizeLocale } from '../locales/isValidLocale';
import { _getLocaleName } from '../locales/getLocaleName';
import { _getLocaleDirection } from '../locales/getLocaleDirection';
import { _isSameDialect } from '../locales/isSameDialect';
import { _isSupersetLocale } from '../locales/isSupersetLocale';
import {
  snapshotLocaleConfig,
  type LocaleConfig,
  type LocaleMatcher,
  type ResolvedLocaleConfig,
} from './localeConfig';
import {
  getRegionProperties,
  type CustomRegionMapping,
} from '../locales/getRegionProperties';
import { _resolveAliasLocale } from '../locales/resolveAliasLocale';
import { _resolveCanonicalLocale } from '../locales/resolveCanonicalLocale';
import type { CutoffFormatOptions } from '../formatting/custom-formats/CutoffFormat/types';

/** `locale` overrides the instance locale for one call. */
type LocaleOption = {
  locale?: string;
};

/** `locales` replaces the whole formatting fallback list for one call. */
type WithLocales<T = object> = T &
  LocaleOption & {
    locales?: string | string[];
  };

type MessageTreeOptions<Values> = WithLocales<{
  values: Values;
  formats: FormatMessageTreeOptions['formats'];
  timeZone?: string;
}>;

function getCustomRegionMapping(
  customMapping: NonNullable<LocaleConfig['customMapping']>
): CustomRegionMapping {
  const customRegionMapping: CustomRegionMapping = {};
  for (const [locale, lp] of Object.entries(customMapping)) {
    if (
      typeof lp === 'object' &&
      lp.regionCode &&
      !customRegionMapping[lp.regionCode]
    ) {
      const { regionName: name, emoji } = lp;
      customRegionMapping[lp.regionCode] = {
        locale,
        ...(name && { name }),
        ...(emoji && { emoji }),
      };
    }
  }
  return customRegionMapping;
}

function getMatchLocale(tag: string): MatchLocale {
  const locale = intlCache.get('Locale', tag);
  return {
    tag,
    language: locale.language,
    script: locale.maximize().script ?? '',
  };
}

/**
 * Approved-locales work that requiresTranslation and determineLocale would
 * otherwise redo on every call: the valid approved locales prepared for
 * matching, in approved order, plus the validated and indexed scope.
 */
type LocaleResolutionScope = {
  configuredLocales: (MatchLocale & {
    locale: string;
    canonicalLocale: string;
  })[];
  approved: ApprovedLocales;
  /** Whether each configured locale needs translating from the default locale. */
  translationRequired: Map<string, boolean>;
};

/**
 * Formatting and locale helpers for a {@link LocaleConfig}, without
 * credentials. Every method takes the values it acts on positionally and an
 * optional options object last; `options.locale` overrides the instance
 * `locale` for one call, and the default locale is the fallback. The locale
 * description helpers (`getLocaleName`, `getLocaleProperties`,
 * `getLocaleEmoji`, `getLocaleDirection`) describe that target locale when
 * called without one, and name locales and regions in it. The configuration
 * is copied and frozen at construction.
 *
 * Every setting is passed in: this class applies no defaults of its own and
 * reads neither the host's time zone nor the clock. `GTIntl` from
 * `generaltranslation` resolves what a caller leaves out.
 *
 * @example
 * const intl = new GTIntl(
 *   { defaultLocale: 'en', locales: ['en', 'es'], timeZone: 'UTC' },
 *   { locale: 'es' }
 * );
 * intl.formatNum(1234); // in es
 * intl.formatNum(1234, { locale: 'fr' }); // in fr
 */
export class GTIntl {
  readonly defaultLocale: string;
  readonly locales: readonly string[];
  readonly customMapping?: LocaleConfig['customMapping'];
  readonly timeZone: string;
  readonly localeMatcher: LocaleMatcher;
  readonly locale?: string;
  // Omitted locales mean no approved-locales restriction; an explicit empty
  // list approves none.
  private readonly approvedLocales?: readonly string[];
  // Built lazily so construction stays cheap for instances that never resolve
  // locales.
  private resolutionScope?: LocaleResolutionScope;
  private customRegionMapping?: ReturnType<typeof getCustomRegionMapping>;

  private getCustomRegionMapping() {
    if (!this.customMapping) return undefined;
    if (this.customRegionMapping) return this.customRegionMapping;
    const customRegionMapping = getCustomRegionMapping(this.customMapping);
    Object.defineProperty(this, 'customRegionMapping', {
      configurable: true,
      value: customRegionMapping,
      writable: true,
    });
    return customRegionMapping;
  }

  private getResolutionScope(): LocaleResolutionScope {
    if (this.resolutionScope) return this.resolutionScope;
    const resolutionScope = this.buildResolutionScope();
    Object.defineProperty(this, 'resolutionScope', {
      configurable: true,
      value: resolutionScope,
      writable: true,
    });
    return resolutionScope;
  }

  private buildResolutionScope(): LocaleResolutionScope {
    const approvedLocalePairs = this.locales.map((locale) => {
      const canonicalLocale = this.resolveCanonicalLocale(locale);
      return {
        locale,
        canonicalLocale,
        // Normalize once with the prepared scope, not during every fallback
        // lookup over the configured list (the regression in #2067).
        standardizedLocale: _standardizeLocale(canonicalLocale),
      };
    });
    const approved = _prepareApprovedLocales(
      approvedLocalePairs.map(({ canonicalLocale }) => canonicalLocale),
      this.customMapping
    );
    // Reuse validation from the prepared scope instead of validating the
    // entire list again.
    const validCodes = new Set(
      Array.from(approved.byLanguage.values()).flatMap((codes) =>
        Array.from(codes)
      )
    );
    return {
      configuredLocales: approvedLocalePairs
        .filter(({ standardizedLocale }) => validCodes.has(standardizedLocale))
        .map(({ locale, canonicalLocale, standardizedLocale }) => ({
          locale,
          canonicalLocale,
          ...getMatchLocale(standardizedLocale),
        })),
      approved,
      translationRequired: new Map(),
    };
  }

  constructor(
    localeConfig: ResolvedLocaleConfig,
    { locale }: LocaleOption = {}
  ) {
    const { locales, customMapping } = snapshotLocaleConfig(localeConfig);
    this.defaultLocale = localeConfig.defaultLocale;
    this.locales = locales ?? Object.freeze([]);
    this.approvedLocales = locales;
    this.customMapping = customMapping;
    this.timeZone = localeConfig.timeZone;
    this.localeMatcher = localeConfig.localeMatcher;
    this.locale = locale;
  }

  private getTargetLocale(options: LocaleOption): string {
    return options.locale || this.locale || this.defaultLocale;
  }

  /**
   * What a format call gives `Intl`: the call's `locales` as they are, or
   * its one target locale. Only a custom alias is resolved, to its code.
   * `Intl` picks from a list, and formats a locale it has no data for in the
   * host's locale.
   */
  private getFormattingLocales(
    locale: string | undefined,
    locales: string | string[] | undefined
  ): string | string[] {
    if (locales === undefined) {
      return this.resolveCanonicalLocale(this.getTargetLocale({ locale }));
    }
    return typeof locales === 'string'
      ? this.resolveCanonicalLocale(locales)
      : locales.map((code) => this.resolveCanonicalLocale(code));
  }

  /**
   * The plural rules of the target locale, which pick a plural or, with
   * `type: 'ordinal'`, an ordinal branch.
   */
  getPluralRules(options: WithLocales<Intl.PluralRulesOptions> = {}) {
    const { locale, locales, ...intlOptions } = options;
    return intlCache.get(
      'PluralRules',
      this.getFormattingLocales(locale, locales),
      intlOptions
    );
  }

  formatNum(
    value: number | bigint,
    options: WithLocales<Intl.NumberFormatOptions> = {}
  ) {
    const { locale, locales, ...intlOptions } = options;
    return _formatNum({
      value,
      locales: this.getFormattingLocales(locale, locales),
      options: intlOptions,
    });
  }

  formatDateTime(
    value: Date | number,
    options: WithLocales<Intl.DateTimeFormatOptions> = {}
  ) {
    const { locale, locales, ...intlOptions } = options;
    return _formatDateTime({
      value,
      locales: this.getFormattingLocales(locale, locales),
      options: {
        ...intlOptions,
        timeZone: intlOptions.timeZone ?? this.timeZone,
      },
    });
  }

  formatCurrency(
    value: number | bigint,
    currency: string,
    options: WithLocales<CurrencyFormatOptions> = {}
  ) {
    const { locale, locales, ...intlOptions } = options;
    return _formatCurrency({
      value,
      currency,
      locales: this.getFormattingLocales(locale, locales),
      options: intlOptions,
    });
  }

  formatRelativeTime(
    value: number,
    unit: Intl.RelativeTimeFormatUnit,
    options: WithLocales<Intl.RelativeTimeFormatOptions> = {}
  ) {
    const { locale, locales, ...intlOptions } = options;
    return _formatRelativeTime({
      value,
      unit,
      locales: this.getFormattingLocales(locale, locales),
      options: intlOptions,
    });
  }

  formatRelativeTimeFromDate(
    date: Date,
    options: WithLocales<
      Intl.RelativeTimeFormatOptions & {
        /** The date to compare with. This package does not read the clock. */
        baseDate: Date;
      }
    >
  ) {
    const { locale, locales, baseDate, ...intlOptions } = options;
    const { value, unit } = _selectRelativeTimeUnit(date, baseDate);
    return _formatRelativeTime({
      value,
      unit,
      locales: this.getFormattingLocales(locale, locales),
      options: intlOptions,
    });
  }

  formatCutoff(value: string, options: WithLocales<CutoffFormatOptions> = {}) {
    const { locale, locales, ...formatOptions } = options;
    return intlCache
      .get(
        'CutoffFormat',
        this.getFormattingLocales(locale, locales),
        formatOptions
      )
      .format(value);
  }

  /**
   * Formats a message tree in this instance's locales and time zone, so a
   * caller passes neither unless it overrides them. Plain values give a
   * string.
   */
  formatMessageTree(
    tree: MessageTree,
    options: MessageTreeOptions<Readonly<Record<string, MessagePlainValue>>>
  ): string;
  /**
   * With rich values or tag formatters, the result is a string, a rich value,
   * a function given for a plain placeholder, or the parts around them.
   */
  formatMessageTree(
    tree: MessageTree,
    options: MessageTreeOptions<MessageValues<unknown>>
  ): unknown;
  formatMessageTree(
    tree: MessageTree,
    options: MessageTreeOptions<MessageValues<unknown>>
  ): unknown {
    const {
      locale,
      locales,
      values,
      formats,
      timeZone = this.timeZone,
    } = options;
    return formatMessageTree<unknown>(
      tree,
      this.getFormattingLocales(locale, locales),
      values,
      { formats, timeZone }
    );
  }

  formatList(
    array: Array<string | number>,
    options: WithLocales<Intl.ListFormatOptions> = {}
  ) {
    const { locale, locales, ...intlOptions } = options;
    return _formatList({
      value: array,
      locales: this.getFormattingLocales(locale, locales),
      options: intlOptions,
    });
  }

  formatListToParts<T>(
    array: Array<T>,
    options: WithLocales<Intl.ListFormatOptions> = {}
  ) {
    const { locale, locales, ...intlOptions } = options;
    return _formatListToParts<T>({
      value: array,
      locales: this.getFormattingLocales(locale, locales),
      options: intlOptions,
    });
  }

  /** The name of `locale` (default: the target locale), in the target locale. */
  getLocaleName(locale?: string, options: LocaleOption = {}) {
    const targetLocale = this.getTargetLocale(options);
    return _getLocaleName(
      locale || targetLocale,
      this.resolveCanonicalLocale(targetLocale) || targetLocale,
      this.customMapping
    );
  }

  /** The emoji of `locale` (default: the target locale). */
  getLocaleEmoji(locale?: string, options: LocaleOption = {}) {
    return _getLocaleEmoji(
      locale || this.getTargetLocale(options),
      this.customMapping
    );
  }

  /**
   * The properties of `locale` (default: the target locale), with names in
   * the target locale.
   */
  getLocaleProperties(locale?: string, options: LocaleOption = {}) {
    const targetLocale = this.getTargetLocale(options);
    return _getLocaleProperties(
      locale || targetLocale,
      this.resolveCanonicalLocale(targetLocale) || targetLocale,
      this.customMapping
    );
  }

  /**
   * Region code, name and emoji, with the name in the target locale. Names and
   * emojis from the `regionCode` entries of `customMapping` (the first locale
   * per region) take precedence.
   */
  getRegionProperties(region: string, options: LocaleOption = {}) {
    return getRegionProperties(
      region,
      this.resolveCanonicalLocale(this.getTargetLocale(options)),
      this.getCustomRegionMapping()
    );
  }

  /**
   * Whether content in `sourceLocale` (default: the default locale) needs
   * translating for the target locale, within the configured locales. Omitted
   * locales mean no restriction; an empty list approves no locale.
   */
  requiresTranslation(options: LocaleOption & { sourceLocale?: string } = {}) {
    const { sourceLocale = this.defaultLocale } = options;
    const targetLocale = this.getTargetLocale(options);
    const { approved, translationRequired } = this.getResolutionScope();
    const fromDefault = sourceLocale === this.defaultLocale;
    let required = fromDefault
      ? translationRequired.get(targetLocale)
      : undefined;
    if (required === undefined) {
      required = _requiresTranslationWithScope(
        this.resolveCanonicalLocale(sourceLocale),
        this.resolveCanonicalLocale(targetLocale),
        this.approvedLocales && approved,
        this.customMapping
      );
      // Kept for configured locales only: a request's locale is not a cache key.
      if (
        fromDefault &&
        (targetLocale === this.defaultLocale ||
          this.locales.includes(targetLocale))
      ) {
        translationRequired.set(targetLocale, required);
      }
    }
    return required;
  }

  /**
   * The best match for `locales` (in preference order) among the configured
   * locales, under its configured spelling, using the configured
   * `localeMatcher`.
   *
   * @param locales - Single BCP 47 locale tag or preference-ordered array. Matches against `this.locales` using `this.localeMatcher` and `this.customMapping`.
   */
  determineLocale(locales: string | string[]) {
    const { configuredLocales } = this.getResolutionScope();
    const requestedLocales = (Array.isArray(locales) ? locales : [locales])
      .map((locale) => ({
        locale,
        canonicalLocale: this.resolveCanonicalLocale(locale),
      }))
      .filter(({ canonicalLocale }) => {
        try {
          // RFC 4647 Lookup truncates variant, extension and private-use
          // subtags, so only the language, script and region must be valid.
          const { language, script, region } = intlCache.get(
            'Locale',
            canonicalLocale
          );
          return _isValidLocale(
            [language, script, region].filter(Boolean).join('-'),
            this.customMapping
          );
        } catch {
          return false;
        }
      })
      .map(({ locale, canonicalLocale }) => ({
        locale,
        ...getMatchLocale(_standardizeLocale(canonicalLocale)),
      }));
    const match = _determineLocale(
      requestedLocales,
      configuredLocales,
      this.localeMatcher
    );
    if (!match) return undefined;
    const { requested, available } = match;
    if (requested.tag !== available.tag) return available.locale;
    // Distinct configured aliases may share a canonical tag. For an exact
    // match, preserve the requested identity, then an exact mapped code,
    // before equivalent spellings.
    return (
      configuredLocales.find(({ locale }) => locale === requested.locale) ??
      configuredLocales.find(
        ({ canonicalLocale }) => canonicalLocale === available.tag
      ) ??
      available
    ).locale;
  }

  /** The text direction of `locale` (default: the target locale). */
  getLocaleDirection(locale?: string, options: LocaleOption = {}) {
    return _getLocaleDirection(
      this.resolveCanonicalLocale(locale || this.getTargetLocale(options))
    );
  }

  /**
   * Validates a BCP 47 locale tag or configured alias against `this.customMapping`.
   *
   * @param locale - Candidate BCP 47 locale tag or configured alias to validate against `this.customMapping`.
   */
  isValidLocale(locale: string) {
    return _isValidLocale(locale, this.customMapping);
  }

  /**
   * Resolves a custom locale alias to its canonical BCP 47 tag using `this.customMapping`.
   *
   * @param locale - Custom alias or BCP 47 locale tag to resolve against `this.customMapping`.
   */
  resolveCanonicalLocale(locale: string) {
    return _resolveCanonicalLocale(locale, this.customMapping);
  }

  /**
   * Maps a canonical BCP 47 locale tag back to its configured alias in `this.customMapping`.
   *
   * @param locale - Canonical BCP 47 locale tag to map back to an alias in `this.customMapping`.
   */
  resolveAliasLocale(locale: string) {
    return _resolveAliasLocale(locale, this.customMapping);
  }

  /**
   * Normalizes the spelling of `locale`; it does not resolve `customMapping` aliases.
   *
   * @param locale - BCP 47 locale tag to normalize.
   */
  standardizeLocale(locale: string) {
    return _standardizeLocale(locale);
  }

  /**
   * Checks whether all provided locales represent compatible dialects after alias resolution.
   *
   * @param locales - Locale codes or configured aliases (individual strings or string arrays) to compare.
   */
  isSameDialect(...locales: (string | string[])[]) {
    return _isSameDialect(
      ...locales.map((locale) =>
        Array.isArray(locale)
          ? locale.map((code) => this.resolveCanonicalLocale(code))
          : this.resolveCanonicalLocale(locale)
      )
    );
  }

  /**
   * Checks whether all provided locales share the same base language after alias resolution.
   *
   * @param locales - Locale codes or configured aliases (individual strings or string arrays) to compare.
   */
  isSameLanguage(...locales: (string | string[])[]) {
    return _isSameLanguage(
      ...locales.map((locale) =>
        Array.isArray(locale)
          ? locale.map((code) => this.resolveCanonicalLocale(code))
          : this.resolveCanonicalLocale(locale)
      )
    );
  }

  /**
   * Checks whether `superLocale` is equal to or broader than `subLocale` after alias resolution.
   *
   * @param superLocale - Candidate broader (or identical) BCP 47 locale tag or configured alias.
   * @param subLocale - Candidate more specific (or identical) BCP 47 locale tag or configured alias.
   */
  isSupersetLocale(superLocale: string, subLocale: string) {
    return _isSupersetLocale(
      this.resolveCanonicalLocale(superLocale),
      this.resolveCanonicalLocale(subLocale)
    );
  }
}
