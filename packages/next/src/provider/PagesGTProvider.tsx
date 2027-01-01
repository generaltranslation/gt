import {
  GTProvider as ReactProvider,
  type SharedGTProviderProps,
} from 'gt-react';
import { useCookiePolicy } from './GTCookies';

export function GTProvider(props: SharedGTProviderProps) {
  const enabled = useCookiePolicy();
  return <ReactProvider {...props} _cookiesEnabled={enabled} />;
}
