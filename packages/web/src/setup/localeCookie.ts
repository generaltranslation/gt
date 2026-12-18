import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import { createGlobalSingleton } from 'gt-i18n/internal';
import { defaultLocaleCookieName } from '../utils/cookieNames';

export type LocaleCookieConfig = { localeCookieName?: string };

/** Module copies of the same framework share the cookie name, not the request locale. */
export function createLocaleCookie(namespace: string) {
  const name = createGlobalSingleton<string>({
    namespace,
    key: 'localeCookieName',
    notInitialized: () =>
      createDiagnosticMessage({
        source: 'gt-' + namespace,
        severity: 'Error',
        whatHappened: 'The locale cookie name is not configured',
        fix: 'Call initializeGT() before reading the locale',
      }),
  });
  return {
    getName: name.get,
    configure(config: LocaleCookieConfig) {
      name.set(config.localeCookieName ?? defaultLocaleCookieName);
    },
  };
}
