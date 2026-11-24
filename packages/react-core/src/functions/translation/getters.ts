import type { GT, M } from 'gt-i18n';
import {
  createGT,
  createMessages,
  loadCreateGTParams,
  type CreateGTParams,
} from 'gt-i18n/internal';
import { readPublishedConditions } from '../../condition-store/publishedConditions';
import { getReadonlyConditionStore } from '../../condition-store/singleton-operations';
import { lookupTranslation } from '../../i18n-store/utils/translations';

/** Binds to what a mounted provider renders with, else to the condition store, as in an app with no provider. */
async function loadParams(): Promise<CreateGTParams> {
  const provider = readPublishedConditions();
  if (!provider) {
    const conditionStore = getReadonlyConditionStore();
    return loadCreateGTParams({
      locale: conditionStore.getLocale(),
      enableI18n: conditionStore.getEnableI18n(),
    });
  }
  const params = await loadCreateGTParams(provider);
  const { translations } = provider;
  const lookupInCache = params.lookupTranslation;
  // With none held for its locale, the cache is all there is to read.
  if (!lookupInCache || !translations[provider.locale]) return params;
  return {
    ...params,
    // As the provider's hooks do: the translations it holds come before the cache, which every provider on the page writes to.
    lookupTranslation: (tree, options) =>
      lookupTranslation(translations, {
        locale: options.$locale,
        content: tree,
        options,
      }) ?? lookupInCache(tree, options),
  };
}

/**
 * Returns a tagged-template GT for the locale on screen once its translations
 * have loaded, for code that no component calls, such as a notification
 * handler. In components, use `useGT()`.
 *
 * @example
 * const t = await getGT();
 * notify(t`Download finished`);
 */
export async function getGT(): Promise<GT> {
  return createGT(await loadParams());
}

/**
 * Returns an m, which renders messages from `msg()`, for the locale on screen
 * once its translations have loaded, for code that no component calls. In
 * components, use `useMessages()`.
 *
 * @example
 * const m = await getMessages();
 * notify(m(downloadFinished));
 */
export async function getMessages(): Promise<M> {
  return createMessages(await loadParams());
}
