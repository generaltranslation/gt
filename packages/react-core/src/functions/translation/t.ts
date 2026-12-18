import type { GT, GTOptions } from 'gt-i18n';
import {
  createGT,
  isPrecomputedMessage,
  lookupSource,
  renderCachedMessage,
  type PrecomputedMessage,
} from 'gt-i18n/internal';
import { getConditionStore } from '../../condition-store/singleton-operations';
import { getI18nConfig } from '../../setup/i18nConfig';
import { lookupSpaTranslation } from './lookupSpaTranslation';
import { isSpa, reportServerRenderedUse } from './spaOnly';

type LooseTag = (strings: TemplateStringsArray, ...holes: unknown[]) => string;
type LooseGT = LooseTag & ((options: GTOptions) => LooseTag);
type PrecomputedValues = Parameters<typeof renderCachedMessage>[1];
type PrecomputedFormats = Parameters<typeof renderCachedMessage>[2];

const gt = /* @__PURE__ */ createGT({
  getLocale: () => getConditionStore().getLocale(),
  lookupTranslation: lookupSpaTranslation,
}) as unknown as typeof sourceGT;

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

const T_FIX =
  'In components, use useGT(); outside them, await getGT(), or write the message with msg()';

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
      fix: T_FIX,
      message: strings.join(''),
    });
  }
  const tagged = spa ? gt : sourceGT;
  const tag = options ? tagged(options) : tagged;
  return tag(strings, ...holes);
}

/**
 * Translates a message tree with the current locale, anywhere in an app set
 * up with initializeGTSPA(), which reloads to change locale. Other apps use
 * useGT() in components and getGT() outside them.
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
        fix: T_FIX,
        message: sourceText(first.$_tree),
      });
      return sourceGT(
        first,
        holes[0] as PrecomputedValues,
        holes[1] as PrecomputedFormats
      );
    }
    if (process.env.NODE_ENV === 'production') {
      return gt(
        first,
        holes[0] as PrecomputedValues,
        holes[1] as PrecomputedFormats
      );
    }
    return renderCachedMessage(
      first,
      holes[0] as PrecomputedValues,
      holes[1] as PrecomputedFormats,
      getConditionStore().getLocale()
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
