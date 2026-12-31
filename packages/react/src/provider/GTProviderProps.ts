import type { InternalGTProviderProps } from '@generaltranslation/react-core/components';
import { BrowserConditionStoreParams } from '../condition-store/BrowserConditionStore';

/**
 * We force the user to pass translations so they can be synchronously accessed
 *
 * - {@link InternalGTProviderProps} - requires translations and dictionaries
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
    /** @internal Browser cookie policy supplied by gt-next. */
    _cookiesEnabled?: boolean;
    locale: string;
    /** @internal The App Router omitted the catalog, so only provider and segment snapshots can be rendered. */
    _snapshotOnly?: boolean;
  };
