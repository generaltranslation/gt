import type { GT, GTOptions } from 'gt-i18n';
import {
  createGT,
  isPrecomputedMessage,
  lookupSource,
  renderCachedMessage,
  type PrecomputedMessage,
} from 'gt-i18n/internal';
import { getReadonlyConditionStore } from '../../condition-store/singleton-operations';
import { getI18nConfig } from '../../setup/i18nConfig';
import { isSpa, reportServerRenderedUse } from './spaOnly';

type LooseTag = (strings: TemplateStringsArray, ...holes: unknown[]) => string;
type LooseGT = LooseTag & ((options: GTOptions) => LooseTag);
type PrecomputedValues = Parameters<typeof renderCachedMessage>[1];
type PrecomputedFormats = Parameters<typeof renderCachedMessage>[2];

const gt = /* @__PURE__ */ createGT({
  getLocale: () => getReadonlyConditionStore().getLocale(),
}) as unknown as LooseGT;

// Outside an SPA, t renders the source once the misuse is reported.
const sourceGT = /* @__PURE__ */ createGT({
  getLocale: () => getI18nConfig().getDefaultLocale(),
  lookupTranslation: lookupSource,
}) as unknown as ((
  site: PrecomputedMessage,
  values: PrecomputedValues,
  formats: PrecomputedFormats
) => string) &
  LooseGT;

function sourceText(tree: PrecomputedMessage['$_tree']): string {
  if (!Array.isArray(tree)) return tree;
  return tree.filter((node) => typeof node === 'string').join('');
}

function translate(
  options: GTOptions | undefined,
  strings: TemplateStringsArray,
  holes: unknown[]
): string {
  const spa = isSpa();
  if (!spa) {
    reportServerRenderedUse({
      name: 't',
      fix: 'In components, use useGT(); in a request on a server, use getGT()',
      message: strings.join(''),
    });
  }
  const tagged = spa ? gt : sourceGT;
  const tag = options ? tagged(options) : tagged;
  return tag(strings, ...holes);
}

/**
 * Translates a message tree with the current locale, for code outside
 * components in the browser or in a native app, such as an event handler or
 * a store. Components use useGT(), which renders again when the locale
 * changes, and a request on a server uses getGT().
 *
 * @example
 * t`Hello, ${{ name }}!`;
 * t({ context: 'button' })`Save`;
 */
export const t = ((
  first: TemplateStringsArray | GTOptions | PrecomputedMessage,
  ...holes: unknown[]
) => {
  // A compiler passes the call site's precomputed message with its values.
  if (isPrecomputedMessage(first)) {
    if (!isSpa()) {
      reportServerRenderedUse({
        name: 't',
        fix: 'In components, use useGT(); in a request on a server, use getGT()',
        message: sourceText(first.$_tree),
      });
      return sourceGT(
        first,
        holes[0] as PrecomputedValues,
        holes[1] as PrecomputedFormats
      );
    }
    return renderCachedMessage(
      first,
      holes[0] as PrecomputedValues,
      holes[1] as PrecomputedFormats,
      getReadonlyConditionStore().getLocale()
    );
  }
  if (Array.isArray(first)) {
    return translate(
      undefined,
      first as unknown as TemplateStringsArray,
      holes
    );
  }
  return (strings: TemplateStringsArray, ...nested: unknown[]) =>
    translate(first as GTOptions, strings, nested);
}) as GT;
