import {
  GTProvider as ReactProvider,
  type SharedGTProviderProps,
} from 'gt-react';
import { useCookiesEnabled } from './GTCookies';

export function GTProvider(props: SharedGTProviderProps) {
  const enabled = useCookiesEnabled();
  return <ReactProvider {...props} _cookiesEnabled={enabled} />;
}
