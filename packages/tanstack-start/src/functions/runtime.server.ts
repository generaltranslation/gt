import { getServerConditionStore } from 'gt-tanstack-start/internal/initializeGT.server';
import type { GT, M } from 'gt-i18n';
import {
  getGT as getGTForLocale,
  getMessages as getMessagesForLocale,
} from 'gt-i18n/internal';

/** Return the locale of the current request or browser. */
export function getLocale(): string {
  return getServerConditionStore().getLocale();
}

/**
 * Return a tagged-template GT for the current locale once its translations
 * load. Use it in loaders, `head` data and server functions; in components,
 * use `useGT()`.
 */
export function getGT(): Promise<GT> {
  return getGTForLocale({ locale: getLocale() });
}

/**
 * Return an m, which renders messages from msg(), for the current locale once
 * its translations load. Use it in loaders, `head` data and server functions;
 * in components, use `useMessages()`.
 */
export function getMessages(): Promise<M> {
  return getMessagesForLocale({ locale: getLocale() });
}
