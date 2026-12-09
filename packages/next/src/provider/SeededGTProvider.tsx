'use client';

import { GTProvider as ReactGTProvider, type GTProviderProps } from 'gt-react';
import { useSeededTranslations } from '@generaltranslation/react-core/components';

function SeededGTProvider(props: GTProviderProps) {
  const translations = useSeededTranslations(props.translations ?? {});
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
