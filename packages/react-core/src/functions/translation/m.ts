import type { M, Msg } from 'gt-i18n';
import { createMessages, lookupSource } from 'gt-i18n/internal';
import { getReadonlyConditionStore } from '../../condition-store/singleton-operations';
import { getI18nConfig } from '../../setup/i18nConfig';
import { isSpa, reportServerRenderedUse } from './spaOnly';

const messages = /* @__PURE__ */ createMessages({
  getLocale: () => getReadonlyConditionStore().getLocale(),
});

// Outside an SPA, m renders the source once the misuse is reported.
const sourceMessages = /* @__PURE__ */ createMessages({
  getLocale: () => getI18nConfig().getDefaultLocale(),
  lookupTranslation: lookupSource,
});

function sourceOf(message: string | Msg | null | undefined) {
  if (message == null) return undefined;
  if (typeof message === 'string') return message;
  const { tree } = message;
  if (!Array.isArray(tree)) return tree;
  return tree.filter((node) => typeof node === 'string').join('');
}

/**
 * Renders a message from msg() with the current locale, for code outside
 * components in the browser or in a native app, such as an event handler or
 * a store. Components use useMessages(), which renders again when the locale
 * changes, and a request on a server uses getMessages().
 *
 * @example
 * const greeting = msg`Hello, ${{ name }}!`;
 * m(greeting);
 * m(greeting, { name: 'Bo' });
 */
export const m = ((
  message: string | Msg | null | undefined,
  values?: Record<string, unknown>
) => {
  if (!isSpa()) {
    reportServerRenderedUse({
      name: 'm',
      fix: 'In components, use useMessages(); in a request on a server, use getMessages()',
      message: sourceOf(message),
    });
    return sourceMessages(message, values);
  }
  return messages(message, values);
}) as M;
