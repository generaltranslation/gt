import type { M, Msg } from 'gt-i18n';
import { createMessages, lookupSource } from 'gt-i18n/internal';
import { getConditionStore } from '../../condition-store/singleton-operations';
import { getI18nConfig } from '../../setup/i18nConfig';
import { lookupSpaTranslation } from './lookupSpaTranslation';
import { isSpa, reportServerRenderedUse } from './spaOnly';

const messages = /* @__PURE__ */ createMessages({
  getLocale: () => getConditionStore().getLocale(),
  lookupTranslation: lookupSpaTranslation,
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
 * Renders a message from msg() with the current locale, anywhere in an app
 * set up with initializeGTSPA(), which reloads to change locale. Other apps
 * use useMessages() in components and getMessages() outside them.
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
      fix: 'In components, use useMessages(); outside them, await getMessages()',
      message: sourceOf(message),
    });
    return sourceMessages(message, values);
  }
  return messages(message, values);
}) as M;
