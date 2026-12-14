import { ensureGlobalTranslationsSnapshot } from '@generaltranslation/react-core/pure';
import { StoredConditionStore } from '@generaltranslation/react-core/components';
import { setCookieValue } from './cookies';
import { readBrowserLocale } from './readBrowserLocale';

/** The condition store of a browser app that changes locale in place: it keeps what the visitor chose in cookies, which a server reads too. */
export class CookieConditionStore extends StoredConditionStore {
  readonly ensureTranslations =
    process.env.NODE_ENV === 'production'
      ? ensureGlobalTranslationsSnapshot
      : undefined;

  protected readLocale(cookieName: string) {
    return readBrowserLocale(cookieName);
  }

  protected write(cookieName: string, value: string) {
    setCookieValue({ cookieName, value });
  }
}
