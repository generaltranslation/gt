import {
  GTProvider as ReactProvider,
  type GTProviderProps,
} from 'gt-react/compat';
import { useCookiesEnabled } from '../provider/GTCookies';

export function GTProvider(props: GTProviderProps) {
  const enabled = useCookiesEnabled();
  return <ReactProvider {...props} _cookiesEnabled={enabled} />;
}
