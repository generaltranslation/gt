import { getConditionStore } from '@generaltranslation/react-core/pure';
import type { GT, M } from 'gt-i18n';
import { createGT, createMessages } from 'gt-i18n/internal';
import { loadClientGTParams } from '../setup/translations.client';

/** Return the locale of the current request or browser. */
export function getLocale(): string {
  return getConditionStore().getLocale();
}

/**
 * Return a tagged-template GT for the current locale once its translations
 * load. Use it in loaders, `head` data and server functions; in components,
 * use `useGT()`.
 */
export function getGT(): Promise<GT> {
  return loadClientGTParams({ locale: getLocale() }).then(createGT);
}

/**
 * Return an m, which renders messages from msg(), for the current locale once
 * its translations load. Use it in loaders, `head` data and server functions;
 * in components, use `useMessages()`.
 */
export function getMessages(): Promise<M> {
  return loadClientGTParams({ locale: getLocale() }).then(createMessages);
}
