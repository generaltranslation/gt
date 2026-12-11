'use client';

import { GTProvider as ReactGTProvider, type GTProviderProps } from 'gt-react';
import { useSegmentSeeds } from '../utils/client-seed-boundary';

function SeededGTProvider(props: GTProviderProps) {
  const translations = useSegmentSeeds(
    props.translations && props.locale,
    props.translations
  );
  return props.translations === undefined ? (
    <ReactGTProvider {...props} />
  ) : (
    <ReactGTProvider {...props} translations={translations} />
  );
}

/**
 * gt-react's GTProvider, which in a build that splits translations also takes
 * the translations of the page seeds above it.
 */
export const GTProvider =
  process.env._GENERALTRANSLATION_SPLIT_TRANSLATIONS === 'true'
    ? SeededGTProvider
    : ReactGTProvider;
