import {
  useInternalLocaleSelector,
  useSetLocale,
} from '@generaltranslation/react-core/hooks';
import type { InternalLocaleSelectorResult } from '@generaltranslation/react-core/hooks';

// Explicit return types are required: project references make TypeScript try to
// name the inferred selector types, which otherwise reach into
// generaltranslation's non-portable bundled declarations (TS2742).
/**
 * Returns reactive locale state, display metadata, and a setter for building custom native locale selectors.
 *
 * @param locales - Optional subset of configured BCP 47 locale codes to expose. Defaults to all configured locales.
 */
export function useLocaleSelector(
  locales?: string[]
): InternalLocaleSelectorResult & { setLocale: (locale: string) => void } {
  const setLocale = useSetLocale();
  return { setLocale, ...useInternalLocaleSelector(locales) };
}
