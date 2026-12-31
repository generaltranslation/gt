import {
  GTProvider as ReactProvider,
  type GTProviderProps,
} from 'gt-react/compat';
import { useCookiePolicy } from '../provider/GTCookies';

export function GTProvider(props: GTProviderProps) {
  const enabled = useCookiePolicy();
  return <ReactProvider {...props} _cookiesEnabled={enabled} />;
}
