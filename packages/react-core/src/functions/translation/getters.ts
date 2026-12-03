import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import type { GT, M } from 'gt-i18n';
import {
  createGT,
  createMessages,
  loadCreateGTParams,
  type CreateGTParams,
} from 'gt-i18n/internal';
import {
  getReadonlyConditionStore,
  isReadonlyConditionStoreInitialized,
} from '../../condition-store/singleton-operations';

const createNoConditionStoreError = (name: 'getGT' | 'getMessages') =>
  createDiagnosticMessage({
    source: '@generaltranslation/react-core',
    severity: 'Error',
    whatHappened: `${name}() has no locale to read`,
    why: 'no condition store is set up: a request has one on a server, and initializeGTSPA() creates one in the browser',
    fix: `Under a <GTProvider>, only components know the locale: use ${name === 'getGT' ? 'useGT()' : 'useMessages()'} in a component, and pass what it returns to code outside components`,
  });

/** Binds to the condition store: the locale of a request on a server, and of the whole app where no provider keeps it. */
async function loadParams(
  name: 'getGT' | 'getMessages'
): Promise<CreateGTParams> {
  if (!isReadonlyConditionStoreInitialized()) {
    throw new Error(createNoConditionStoreError(name));
  }
  const conditionStore = getReadonlyConditionStore();
  return loadCreateGTParams({
    locale: conditionStore.getLocale(),
    enableI18n: conditionStore.getEnableI18n(),
  });
}

/**
 * Returns a tagged-template GT for the current locale once its translations
 * have loaded, for code that no component calls: the locale of the request on
 * a server, such as in a route loader or a server function, and the locale of
 * the app where no provider keeps it. Under a provider that keeps the locale,
 * only components know it: use `useGT()`.
 *
 * @example
 * const t = await getGT();
 * notify(t`Download finished`);
 */
export async function getGT(): Promise<GT> {
  return createGT(await loadParams('getGT'));
}

/**
 * Returns an m, which renders messages from `msg()`, for the current locale
 * once its translations have loaded, for code that no component calls: the
 * locale of the request on a server, and the locale of the app where no
 * provider keeps it. Under a provider that keeps the locale, only components
 * know it: use `useMessages()`.
 *
 * @example
 * const m = await getMessages();
 * notify(m(downloadFinished));
 */
export async function getMessages(): Promise<M> {
  return createMessages(await loadParams('getMessages'));
}
