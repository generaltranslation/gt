import type { GT, M } from 'gt-i18n';
import {
  getGT as getGTForLocale,
  getMessages as getMessagesForLocale,
} from 'gt-i18n/internal';
import { getAsyncConditionStore } from '../async-i18n-cache/singleton-operations';

/**
 * Loads the translations for the current withGT() locale, then returns a GT
 * bound to that locale.
 *
 * @example
 * await withGT('fr', async () => {
 *   const t = await getGT();
 *   t`Hello, ${{ name }}!`;
 * });
 */
export function getGT(): Promise<GT> {
  return getGTForLocale({ locale: getAsyncConditionStore().getLocale() });
}

/**
 * Loads the translations for the current withGT() locale, then returns an m
 * bound to that locale, which renders messages from msg().
 *
 * @example
 * const greeting = msg`Hello, ${{ name }}!`;
 * await withGT('fr', async () => {
 *   const m = await getMessages();
 *   m(greeting);
 * });
 */
export function getMessages(): Promise<M> {
  return getMessagesForLocale({ locale: getAsyncConditionStore().getLocale() });
}
