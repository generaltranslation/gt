import type {
  InternalGTProviderProps,
  SelfLoadingGTProviderProps,
} from '@generaltranslation/react-core/components';
import { BrowserConditionStoreParams } from '../condition-store/BrowserConditionStore';

/**
 * We force the user to pass translations so they can be synchronously accessed
 *
 * - {@link InternalGTProviderProps} - requires translations
 * - {@link BrowserConditionStoreParams} - requires locale
 */
export type SharedGTProviderProps = Omit<
  InternalGTProviderProps,
  | 'i18nStore'
  | 'region'
  | 'enableI18n'
  | 'setLocale'
  | 'setRegion'
  | 'setEnableI18n'
> &
  Omit<BrowserConditionStoreParams, 'locale'> & {
    locale: string;
    /**
     * @internal Whether to save the locale, region and enableI18n to their
     * cookies. Integrations turn it off while rendering state the visitor did
     * not choose, such as a prerendered shell during hydration.
     * @default true
     */
    _syncConditions?: boolean;
    /**
     * @internal Whether `translations` holds only part of the locale, with
     * `<GTSegment>`s adding the rest. Its renders then find only what it and
     * its segments hold, not what other providers put in the shared cache.
     * @default false
     */
    _partialTranslations?: boolean;
  };

/**
 * A provider that is given `translations` renders them. One that is given
 * none loads each locale's translations itself. The providers on a page share
 * one catalog for each locale, so giving two of them different translations
 * of the same message in one locale is not supported.
 */
export type GTProviderProps =
  | SharedGTProviderProps
  | (SelfLoadingGTProviderProps & { translations?: undefined });
