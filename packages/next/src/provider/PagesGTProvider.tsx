import { GTProvider as ReactProvider, type GTProviderProps } from 'gt-react';
import { useCookiesEnabled } from './GTCookies';

export function GTProvider(props: GTProviderProps) {
  const enabled = useCookiesEnabled();
  if (props.translations === undefined) return <ReactProvider {...props} />;
  return <ReactProvider {...props} _cookiesEnabled={enabled} />;
}
