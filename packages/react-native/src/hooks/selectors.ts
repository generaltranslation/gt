import {
  useInternalLocaleSelector,
  useSetLocale,
} from '@generaltranslation/react-core/hooks';
import type { InternalLocaleSelectorResult } from '@generaltranslation/react-core/hooks';

// Explicit return types are required: project references make TypeScript try to
// name the inferred selector types, which otherwise reach into
// generaltranslation's non-portable bundled declarations (TS2742).
export function useLocaleSelector(
  locales?: string[]
): InternalLocaleSelectorResult & { setLocale: (locale: string) => void } {
  const setLocale = useSetLocale();
  return { setLocale, ...useInternalLocaleSelector(locales) };
}
