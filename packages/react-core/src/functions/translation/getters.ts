import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
import type { GT, M } from 'gt-i18n';
import {
  createGT,
  createMessages,
  loadCreateGTParams,
  lookupSource,
  type CreateGTParams,
} from 'gt-i18n/internal';
import { loadGlobalTranslationsSnapshot } from '../../translations-snapshot/loadGlobalTranslationsSnapshot';
import { lookupGlobalSnapshotTranslation } from '../../translations-snapshot/lookupGlobalSnapshotTranslation';
import { isTranslationsSnapshotLoaderInitialized } from '../../translations-snapshot/singleton-operations';
import { getI18nConfig } from '../../setup/i18nConfig';
import {
  getConditionStore,
  isConditionStoreInitialized,
} from '../../condition-store/singleton-operations';

const createNoConditionStoreError = (name: 'getGT' | 'getMessages') =>
  createDiagnosticMessage({
    source: '@generaltranslation/react-core',
    severity: 'Error',
    whatHappened: `${name}() has no locale to read`,
    why: 'no condition store is set up: initializeGT() creates one in the browser and in a native app, and a request has one on a server',
    fix: `Call initializeGT() first. Where a server gives the provider its locale, only components know it: use ${name === 'getGT' ? 'useGT()' : 'useMessages()'} in a component, and pass what it returns to code outside components`,
  });

async function loadParams(
  name: 'getGT' | 'getMessages'
): Promise<CreateGTParams> {
  if (!isConditionStoreInitialized()) {
    throw new Error(createNoConditionStoreError(name));
  }
  const locale = getConditionStore().getLocale();
  if (
    process.env.NODE_ENV === 'production' &&
    isTranslationsSnapshotLoaderInitialized()
  ) {
    const getLocale = () => locale;
    if (locale === getI18nConfig().getDefaultLocale()) {
      return { getLocale, lookupTranslation: lookupSource };
    }
    await loadGlobalTranslationsSnapshot(locale);
    return { getLocale, lookupTranslation: lookupGlobalSnapshotTranslation };
  }
  return loadCreateGTParams({ locale });
}

/**
 * Returns a `t` for the current locale once its translations have loaded,
 * for code outside components: the locale of the request on a server, and of
 * the app in the browser and in a native app.
 *
 * @example
 * const t = await getGT();
 * notify(t`Download finished`);
 */
export async function getGT(): Promise<GT> {
  return createGT(await loadParams('getGT'));
}

/**
 * Returns an `m`, which renders messages from `msg()`, for the current
 * locale once its translations have loaded, for code outside components.
 *
 * @example
 * const m = await getMessages();
 * notify(m(downloadFinished));
 */
export async function getMessages(): Promise<M> {
  return createMessages(await loadParams('getMessages'));
}
