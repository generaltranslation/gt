import type { GT, M } from 'gt-i18n';
import {
  createGT,
  createMessages,
  loadCreateGTParams,
  lookupSource,
  type CreateGTParams,
} from 'gt-i18n/internal';
import {
  onPublishedConditionsChange,
  readPublishedConditions,
  type Published,
} from '../../condition-store/publishedConditions';
import { getReadonlyConditionStore } from '../../condition-store/singleton-operations';
import {
  holdsEntries,
  lookupTranslation,
  lookupUnderProvider,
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

const currentMessages = new WeakMap<Published, M>();

/**
 * Returns an m that renders messages from `msg()` as the mounted provider's
 * `useMessages()` does, in the locale on screen, or undefined when no provider
 * is mounted. It loads nothing. It keeps the locale and the translations the
 * provider held when it was returned, and reads anything else from the cache
 * as it renders, so call it where the message renders. In components, use
 * `useMessages()`.
 *
 * @example
 * notify((getCurrentMessages() ?? mFallback)(downloadFinished));
 */
export function getCurrentMessages(): M | undefined {
  const provider = readPublishedConditions();
  if (!provider) return undefined;
  let messages = currentMessages.get(provider);
  if (!messages) {
    const { locale, enableI18n, translations, i18nStore } = provider;
    messages = createMessages({
      getLocale: () => locale,
      getEnableI18n: () => enableI18n,
      lookupTranslation: lookupUnderProvider(
        locale,
        translations,
        (tree, options) =>
          i18nStore.getTranslateSnapshot(
            { locale: options.$locale, content: tree, options },
            translations
          )
      ),
    });
    currentMessages.set(provider, messages);
  }
  return messages;
}

/**
 * Runs a function after each change of what `getCurrentMessages()` returns:
 * when a provider mounts or unmounts, shows another locale, or has loaded the
 * translations of the one on screen. For text produced outside components,
 * such as a document title, which has to be produced again. The function runs
 * after the commit that shows the change, before the browser paints it.
 * @returns A function that stops the calls
 *
 * @example
 * const stop = onCurrentMessagesChange(() => {
 *   document.title = (getCurrentMessages() ?? mFallback)(title);
 * });
 */
export function onCurrentMessagesChange(listener: () => void): () => void {
  return onPublishedConditionsChange(listener);
}
