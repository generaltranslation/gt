import type { MessageTree } from '@generaltranslation/icu';
import { Variable } from './variables';

/**
 * Map of data-_gt properties to their corresponding React props
 */
export const HTML_CONTENT_PROPS = {
  pl: 'placeholder',
  ti: 'title',
  alt: 'alt',
  arl: 'aria-label',
  arb: 'aria-labelledby',
  ard: 'aria-describedby',
} as const;

export type HtmlContentPropKeysRecord = Partial<
  Record<keyof typeof HTML_CONTENT_PROPS, string>
>;
export type HtmlContentPropValuesRecord = Partial<
  Record<(typeof HTML_CONTENT_PROPS)[keyof typeof HTML_CONTENT_PROPS], string>
>;

/**
 * The elements whose props are branches, each with the transformation its
 * branches are stored under.
 */
export const BRANCH_TRANSFORMATIONS = {
  Select: 's',
  Plural: 'p',
  Ordinal: 'o',
} as const;

export type BranchElementName = keyof typeof BRANCH_TRANSFORMATIONS;

/**
 * GTProp is an internal property used to contain data for translating and rendering elements.
 * note, transformations are only read on the server side if they are 'plural' or 'branch'
 */
export type GTProp = {
  /** Map from branch key (such as a CLDR plural category or `<Select>` value) to serialized branch content. */
  b?: Record<string, JsxChildren>;
  /** Branch transformation type: `'s'` for `<Select>`, `'p'` for `<Plural>`, or `'o'` for `<Ordinal>`. */
  t?: (typeof BRANCH_TRANSFORMATIONS)[BranchElementName];
} & HtmlContentPropKeysRecord;

export type JsxElement = {
  /** Element or component tag name (for example, `'strong'`, `'a'`, `'input'`, or `'Plural'`). */
  t?: string;
  /** Numeric position index matching translated elements back to original React elements. */
  i?: number;
  /** Additional translatable data on the element, including branch maps and compact HTML attributes. */
  d?: GTProp;
  /** Nested child content inside the element. */
  c?: JsxChildren;
};

export type JsxChild = string | JsxElement | Variable;

/**
 * The format of the string content
 */
export type StringFormat = 'ICU' | 'I18NEXT' | 'STRING';

/**
 * The shape of content in each data format. A value alone does not tell its
 * format apart (ICU, I18next and plain messages are all strings, and an array
 * of strings is both JSX children and a message tree), so pair content with
 * its format where the difference matters.
 */
export type ContentByFormat = {
  /** Serialized `<T>` component trees with nested elements, branches, and variables. */
  JSX: JsxChildren;
  /** Raw ICU MessageFormat strings. */
  ICU: string;
  /** Raw i18next message strings. */
  I18NEXT: string;
  /** Plain text strings, or Markdown/MDX documents paired with `fileFormat`. */
  STRING: string;
  /** Parsed ICU message trees used by `t` tagged templates and v12 catalogs. */
  MESSAGE_TREE: MessageTree;
};

/**
 * The format of the content.
 */
export type DataFormat = keyof ContentByFormat;

/**
 * The content of the given data formats.
 */
export type ContentFor<F extends DataFormat> = ContentByFormat[F];

/**
 * String format content.
 */
export type StringContent = ContentFor<StringFormat>;

/**
 * Content in any data format: what translation catalogs store.
 */
export type Content = ContentFor<DataFormat>;

/**
 * GT's persisted rich-content wire format.
 *
 * React preserves scalar boolean and null children, including nested element
 * content and Select or Plural alternatives. Arrays omit those empty-rendering
 * primitives through React's child normalization.
 */
export type JsxChildren = boolean | null | JsxChild | JsxChild[];
