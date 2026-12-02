import type { MessageTree, MessageFormats } from '@generaltranslation/icu';
import { forEachPlaceholder } from '@generaltranslation/icu/internal';
import { createGtI18nDiagnostic } from '../logs/diagnostics';
import {
  type CreateGTParams,
  createRenderTree,
  formatSource,
  getGT,
  loadCreateGTParams,
  type RenderTree,
  renderTreeWithCurrentConditions,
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

/** Creates an m that renders like the GT createGT returns for `params`. */
export function createMessages(params: CreateGTParams): M {
  return createMessagesFrom(createRenderTree(params));
}

function createMessagesFrom(renderTree: RenderTree): M {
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

/**
 * Renders a message from `msg()` with the current locale, as `t`
 * translates a template, for code outside components. Under a provider it
 * renders the source until the provider has mounted, so call it where the
 * message is shown, not at the top level of a module. In a component, use
 * `useMessages()`, which renders again when the locale changes; on a server,
 * `getMessages()`.
 *
 * @example
 * const greeting = msg`Hello, ${{ name }}!`;
 * m(greeting);
 * m(greeting, { name: 'Bo' });
 */
export const m: M = /* @__PURE__ */ createMessagesFrom(
  /* @__PURE__ */ renderTreeWithCurrentConditions('m')
);

/** Loads the locale's translations, then returns an m bound to that locale. */
export async function getMessages(
  conditions: Parameters<typeof getGT>[0]
): Promise<M> {
  return createMessages(await loadCreateGTParams(conditions));
}

/**
 * An m that never translates: it renders the source in the default locale,
 * which is the library's in code paths without i18n.
 *
 * @example
 * function label(m: M = mFallback) {
 *   return m(msg('Save'));
 * }
 */
export const mFallback: M = ((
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
