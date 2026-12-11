'use client';

import {
  GTProvider as CompatGTProvider,
  type GTProviderProps,
} from 'gt-react/compat';
import { useSegmentSeeds } from '../utils/client-seed-boundary';

function SeededGTProvider(props: GTProviderProps) {
  return (
    <CompatGTProvider
      {...props}
      translations={useSegmentSeeds(props.locale, props.translations)}
    />
  );
}

/**
 * gt-react's /compat GTProvider, which in a build that splits translations
 * also takes the translations of the page seeds above it.
 */
export const GTProvider =
  process.env._GENERALTRANSLATION_SPLIT_TRANSLATIONS === 'true'
    ? SeededGTProvider
    : CompatGTProvider;
