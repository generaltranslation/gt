import type { GT, M } from 'gt-i18n';
import {
  createGT,
  createMessages,
  loadCreateGTParams,
  lookupSource,
  readPublishedConditions,
  type CreateGTParams,
} from 'gt-i18n/internal';
import { getReadonlyConditionStore } from '../../condition-store/singleton-operations';
import {
  holdsEntries,
  lookupTranslation,
} from '../../i18n-store/utils/translations';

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
  // With translation off nothing is read, and with none held for its locale the cache is all there is to read.
  if (
    !provider.enableI18n ||
    !lookupInCache ||
    !translations[provider.locale]
  ) {
    return params;
  }
  // Bound to the default locale when the getter was called, where a message is its own entry unless the provider was given one.
  if (
    lookupInCache === lookupSource &&
    !holdsEntries(translations, provider.locale)
  ) {
    return params;
  }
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
 * Returns a tagged-template GT for the current locale once its translations
 * have loaded: the mounted provider's locale, else the condition store's. It
 * is for code outside components that can wait for them; the exported `t` is
 * synchronous and loads nothing. In components, use `useGT()`.
 *
 * @example
 * const t = await getGT();
 * notify(t`Download finished`);
 */
export async function getGT(): Promise<GT> {
  return createGT(await loadParams());
}

/**
 * Returns an m, which renders messages from `msg()`, for the current locale
 * once its translations have loaded, as `getGT()` returns a GT. In components,
 * use `useMessages()`.
 *
 * @example
 * const m = await getMessages();
 * notify(m(downloadFinished));
 */
export async function getMessages(): Promise<M> {
  return createMessages(await loadParams());
}
