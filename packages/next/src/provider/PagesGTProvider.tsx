import { GTProvider as ReactProvider, type GTProviderProps } from 'gt-react';
import { useCookiePolicy } from './GTCookies';

export function GTProvider(props: GTProviderProps) {
  const enabled = useCookiePolicy();
  if (props.translations === undefined) return <ReactProvider {...props} />;
  return <ReactProvider {...props} _cookiesEnabled={enabled} />;
}
