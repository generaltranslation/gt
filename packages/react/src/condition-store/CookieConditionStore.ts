import { StoredConditionStore } from '@generaltranslation/react-core/components';
import { getCookieValue, setCookieValue } from './cookies';
import { readBrowserLocale } from './readBrowserLocale';

/** The condition store of a browser app that changes locale in place: it keeps what the visitor chose in cookies, which a server reads too. */
export class CookieConditionStore extends StoredConditionStore {
  protected readLocale(cookieName: string) {
    return readBrowserLocale(cookieName);
  }

  protected read(cookieName: string) {
    return getCookieValue({ cookieName });
  }

  protected write(cookieName: string, value: string) {
    setCookieValue({ cookieName, value });
  }
}
