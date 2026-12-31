import type {
  InternalGTProviderProps,
  SelfLoadingGTProviderProps,
} from '@generaltranslation/react-core/components';
import type { TranslationsSnapshot } from '@generaltranslation/react-core/pure';
import { BrowserConditionStoreParams } from '../condition-store/BrowserConditionStore';

/** A provider with translations supplied by the app can render synchronously. */
export type SharedGTProviderProps = Pick<
  InternalGTProviderProps,
  'children' | 'locale' | 'onMissingTranslation'
> &
  Omit<BrowserConditionStoreParams, 'locale'> & {
    /** @internal Browser cookie policy supplied by gt-next. */
    _cookiesEnabled?: boolean;
    /** Preloaded translation snapshot keyed by locale. */
    translations: TranslationsSnapshot;
    /**
     * @internal Whether to save the locale to its cookie. Integrations turn it off while rendering state the visitor did
     * not choose, such as a prerendered shell during hydration.
     * @default true
     */
    _syncConditions?: boolean;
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
