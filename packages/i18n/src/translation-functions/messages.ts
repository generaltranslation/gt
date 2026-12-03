import type { MessageTree, MessageFormats } from '@generaltranslation/icu';
import { forEachPlaceholder } from '@generaltranslation/icu/internal';
import { formatCutoff, formatMessageTree } from 'generaltranslation/internal';
import { defaultDefaultLocale } from '@generaltranslation/format/internal';
import { getWritableConditionStore } from '../condition-store/singleton-operations';
import {
  getI18nConfig,
  isI18nConfigInitialized,
} from '../i18n-config/singleton-operations';
import { createGtI18nDiagnostic } from '../logs/diagnostics';
import {
  type CreateGTParams,
  createRenderTree,
  getGT,
  loadCreateGTParams,
} from './gt';
import { isMsg, type Msg } from './msg';
import type { MessageTreeMetadata } from './renderMessage';

/**
 * Renders a message from msg(): a Msg with its captured values, which
 * `values` override, or a string as literal text. null and undefined are
 * returned unchanged. A plural or select picks its branch from the overridden
 * value. Since `plural()` types its count as `number | bigint` and `select()`
 * its value as a string, a message whose value arrives later comes from a
 * function that takes it, as in `m(files(count))`.
 */
export type M = <T extends string | Msg | null | undefined>(
  message: T,
  values?: Record<string, unknown>
) => T extends string | Msg ? string : T;

type RenderableMessage = {
  tree: MessageTree;
  values: Record<string, unknown>;
  formats: MessageFormats;
  metadata: MessageTreeMetadata;
};

function toRenderable(
  message: string | Msg,
  overrides: Record<string, unknown> | undefined
): RenderableMessage {
  // A string is literal text, which is its own message tree: no ICU parsing,
  // so `{` and `#` are text.
  if (typeof message === 'string') {
    return {
      tree: message,
      values: {},
      formats: {},
      metadata: {},
    };
  }
  if (!isMsg(message)) throw new Error(invalidMsgError);
  const { tree, values, formats, context, maxChars, requiresReview, $_hash } =
    message;
  // Null prototype so names like `__proto__` stay own entries.
  const merged: Record<string, unknown> = Object.create(null);
  // React Flight drops undefined-valued keys, so a source variable without a
  // value reads as the undefined it was captured as.
  forEachPlaceholder(tree, ([name]) => {
    merged[name] = undefined;
  });
  return {
    tree,
    values: Object.assign(merged, values, overrides),
    // Intl checks each option's value when it formats.
    formats: formats as MessageFormats,
    metadata: { context, maxChars, requiresReview, $_hash },
  };
}

const invalidMsgError = createGtI18nDiagnostic({
  severity: 'Error',
  whatHappened: 'm() received an object that is not a message from msg()',
  fix: 'Pass a string, or the object msg() returned with its fields unchanged',
});

/**
 * Renders a tree in the default locale: the config's, or the library's in
 * code paths without i18n, which may never initialize a config.
 */
function formatSource(
  tree: MessageTree,
  values: Record<string, unknown>,
  formats: MessageFormats,
  maxChars: number | undefined
): string {
  const config = isI18nConfigInitialized() ? getI18nConfig() : undefined;
  const locale = config?.getDefaultLocale() ?? defaultDefaultLocale;
  const formatted = config
    ? config.formatMessageTree(tree, { locale, values, formats })
    : formatMessageTree(tree, { locales: locale, values, formats });
  const output = Array.isArray(formatted)
    ? formatted.join('')
    : String(formatted);
  if (maxChars == null) return output;
  return config
    ? config.formatCutoff(output, { locale, maxChars })
    : formatCutoff(output, { locales: locale, maxChars });
}

/** Creates an m that renders like the GT createGT returns for `params`. */
export function createMessages(params: CreateGTParams): M {
  const renderTree = createRenderTree(params);
  return ((message: string | Msg | null | undefined, values?) => {
    if (message == null) return message;
    const {
      tree,
      values: merged,
      formats,
      metadata,
    } = toRenderable(message, values);
    return renderTree(tree, merged, formats, metadata);
  }) as M;
}

/** Global m reading the current locale from the condition store. */
export const m: M = /* @__PURE__ */ createMessages({
  getLocale: () => getWritableConditionStore().getLocale(),
  getEnableI18n: () => getWritableConditionStore().getEnableI18n(),
});

/** Loads the locale's translations, then returns an m bound to that locale. */
export async function getMessages(
  conditions: Parameters<typeof getGT>[0]
): Promise<M> {
  return createMessages(await loadCreateGTParams(conditions));
}

/**
 * Renders the source text of a message on purpose, whatever the current
 * locale, for text that must not follow it, such as a search index, a log
 * line or an analytics label. It formats in the default locale, which is the
 * library's where GT was never set up. To render the current locale, use an
 * `m`: the one `useMessages()` or `getMessages()` returns, or the exported one
 * where the package has it.
 *
 * @example
 * const searchText = mSource(item.title).toLowerCase();
 */
export const mSource: M = ((
  message: string | Msg | null | undefined,
  values?: Record<string, unknown>
) => {
  if (message == null) return message;
  const {
    tree,
    values: merged,
    formats,
    metadata,
  } = toRenderable(message, values);
  return formatSource(tree, merged, formats, metadata.maxChars);
}) as M;
