import {
  createGT,
  createMessages,
  type ConditionStoreInterface,
  type loadCreateGTParams,
} from 'gt-i18n/internal';
import type { GT, M } from 'gt-i18n';

/**
 * The translation functions, bound to where an entry reads the locale (the
 * request on the server, the browser store in the browser) and how it loads
 * translations. Loaders run on both sides, so both entries export the same
 * functions. Each entry documents its exports, since declaration files drop
 * the docs of destructured values.
 */
export function createRuntime(
  getStore: () => ConditionStoreInterface,
  loadParams: typeof loadCreateGTParams
) {
  const getLocale = (): string => getStore().getLocale();
  return {
    getLocale,
    getGT: (): Promise<GT> =>
      loadParams({ locale: getLocale() }).then(createGT),
    getMessages: (): Promise<M> =>
      loadParams({ locale: getLocale() }).then(createMessages),
  };
}
