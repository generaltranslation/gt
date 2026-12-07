import {
  getGT,
  getMessages,
  type ReadonlyConditionStoreInterface,
} from 'gt-i18n/internal';
import type { GT, M } from 'gt-i18n';

/**
 * The translation functions, bound to where an entry reads the locale: the
 * request on the server, the browser store in the browser. Loaders run on
 * both sides, so both entries export the same functions. Each entry documents
 * its exports, since declaration files drop the docs of destructured values.
 */
export function createRuntime(getStore: () => ReadonlyConditionStoreInterface) {
  const getLocale = (): string => getStore().getLocale();
  return {
    getLocale,
    getGT: (): Promise<GT> => getGT({ locale: getLocale() }),
    getMessages: (): Promise<M> => getMessages({ locale: getLocale() }),
  };
}
