'use client';

import { GTProvider, type GTProviderProps } from 'gt-react/compat';
import { useSeededTranslations } from '@generaltranslation/react-core/components';
import { useAppRouterReload } from '../utils/client-boundary';

/**
 * Client boundary for the RSC `/compat` GTProvider. Only here can the bundler
 * pick gt-react's client or server-rendering GTProvider.
 */
export function Client_GTProvider({
  supportsLocaleRefresh,
  ...props
}: GTProviderProps & { supportsLocaleRefresh: boolean }) {
  const reload = useAppRouterReload(supportsLocaleRefresh, props.locale);
  // A build-time constant: see Client_GTProvider in ../utils/client-boundary.
  if (process.env._GENERALTRANSLATION_SPLIT_TRANSLATIONS === 'true') {
    props.translations = useSeededTranslations(props.translations);
  }
  return <GTProvider {...props} _reload={reload} />;
}
