/*
 * Formatting behavior is compatible with intl-messageformat (BSD-3-Clause)
 * while using only native Intl APIs. See THIRD_PARTY_NOTICES.md.
 */

import { intlCache } from '../cache/IntlCache';
import {
  DECIMAL_NUMBER,
  FALLBACK_BRANCH_KEY,
  isPluralCategoryKey,
} from '../settings/syntax';
import type { ExtendedNumberFormatOptions } from '../types-dir/ast';
import type {
  MessageBranches,
  MessageNode,
  MessageTree,
} from '../tree/messageTree';
import type { ParsedNode, ParsedTree } from './formatIcu';
import { messageTreeNodes } from '../tree/walk';
import {
  DATE_TIME_STYLE_NAMES,
  NAMED_NUMBER_STYLES,
  type DateTimeStyleName,
  type MessageFormats,
} from '../settings/formatOptions';

const DATE_TIME_STYLES = new Set<string>(DATE_TIME_STYLE_NAMES);

// ICU formats `{d, date}` and `{t, time}` without a style in the medium style.
export const DEFAULT_DATE_TIME_STYLE: DateTimeStyleName = 'medium';

type PluralValue = number | bigint;

/**
 * A value that formats as text, as in a template literal: `true` is
 * `'true'` and `12n` is `'12'`. `null` and `undefined` format as nothing. A
 * Date is formatted by a date or time node, and as the locale's short date
 * and time elsewhere, as in ICU.
 */
export type MessagePlainValue =
  | string
  | number
  | bigint
  | boolean
  | Date
  | null
  | undefined;

/**
 * Formats a tag's children, such as `(parts) => <b>{parts}</b>`. It returns
 * one part or several; several are spliced into the message, so `R` is the
 * type of one part, not of the array.
 */
export type MessageTagFormatter<R> = (
  parts: Array<string | R>
) => R | Array<string | R>;

/**
 * Values for `formatMessageTree`: plain values, rich values `R` (such as
 * React elements), and tag formatters that return them.
 */
export type MessageValues<R> = Readonly<
  Record<string, MessagePlainValue | R | MessageTagFormatter<R>>
>;

/**
 * A tag's returned array is always several parts, so `R`, the type of one
 * part, cannot be an array, or a union with one, where tags format: `[42]`
 * would reach an outer tag as the number 42, not as one `number[]`.
 */
export type OnePartValues<R> = [Extract<R, readonly unknown[]>] extends [never]
  ? unknown
  : NoInfer<Readonly<Record<string, MessagePlainValue | R>>>;

/**
 * A message with rich values: that value, or the parts around it. Adjacent
 * text is merged, so string-only parts still give one string.
 */
export type FormattedMessage<R> = [R] extends [string]
  ? string
  : string | R | Array<string | R>;

/** Formatting context for `formatMessageTree`, kept out of the tree. */
export type FormatMessageTreeOptions = {
  /**
   * Each formatted variable's formatting context, such as a currency or
   * `timeZone`, as `templateToMessage` returns it; `{}` when the message has
   * none. It is merged over the placeholder's style.
   */
  formats: MessageFormats;
  /**
   * The time zone of a date or time whose formats set none. It is always
   * passed in: this package does not read the host's.
   */
  timeZone: string;
};

/** One part of a formatted message: text, or a rich value. */
type Part<R> = string | R;
type MessageValue<R> = MessageValues<R>[string];

type FormatContext<R> = FormatMessageTreeOptions & {
  /** The ICU string the tree was built from; `''` for a message tree. */
  icu: string;
  locales: string | string[];
  values: MessageValues<R>;
};

/**
 * Formats a message tree without parsing, with native Intl. Plain values
 * format as text, so the result is a string:
 *
 *   formatMessageTree(['Hi ', ['name']], 'en', { name: 'Ada' }, {
 *     formats: {},
 *     timeZone,
 *   }); // 'Hi Ada'
 *
 * A rich value, or a tag formatter's result, is kept as a part:
 *
 *   formatMessageTree(
 *     ['Read the ', ['b', 'tag', 'terms']],
 *     'en',
 *     { b: (parts) => <b>{parts}</b> },
 *     { formats: {}, timeZone }
 *   ); // ['Read the ', <b>terms</b>]
 *
 * Formatting context, like a currency or a time zone, is passed by variable:
 *
 *   formatMessageTree([['total', 'number', 'currency']], 'en', { total: 5 }, {
 *     formats: { total: { currency: 'EUR' } },
 *     timeZone,
 *   }); // '€5.00'
 *
 * The locales go to `Intl` as they are given: it picks from a list, and
 * throws a `RangeError` for one that is not a language tag when it formats
 * with them. A message of text alone formats with any locales.
 */
export function formatMessageTree(
  tree: MessageTree,
  locales: string | string[],
  values: Readonly<Record<string, MessagePlainValue>>,
  options: FormatMessageTreeOptions
): string;
/**
 * With rich values or tag formatters, the result is a string, a rich value,
 * or the parts around them. TypeScript infers `R` from rich values; a tag
 * formatter alone needs it written, as in
 * `formatMessageTree<ReactNode>(tree, locale, { b: (parts) => <b>{parts}</b> }, options)`,
 * since `R` types its `parts`.
 */
export function formatMessageTree<R>(
  tree: MessageTree,
  locales: string | string[],
  values: MessageValues<R> & OnePartValues<R>,
  options: FormatMessageTreeOptions
): FormattedMessage<R>;
export function formatMessageTree<R>(
  tree: MessageTree,
  locales: string | string[],
  values: MessageValues<R>,
  options: FormatMessageTreeOptions
): Part<R> | Part<R>[] {
  return formatParsedTree(tree, '', locales, values, options);
}

/** Formats a message tree or the tree built from an ICU string's syntax tree; `icu` is reported on errors. */
export function formatParsedTree<R>(
  tree: ParsedTree,
  icu: string,
  locales: string | string[],
  values: MessageValues<R>,
  { formats, timeZone }: FormatMessageTreeOptions
): Part<R> | Part<R>[] {
  // Most messages are plain text, which needs no formatter state.
  if (typeof tree === 'string') return tree;
  const context = { icu, locales, values, formats, timeZone };
  const parts = formatNodes(visitedNodes(tree, context), context);
  if (isSinglePart(parts)) return parts[0];
  return parts.length ? parts : '';
}

// A tag can render `undefined` as a part, so only the length says there is one.
function isSinglePart<R>(parts: Part<R>[]): parts is [Part<R>] {
  return parts.length === 1;
}

function formatNodes<R>(
  nodes: MessageNode<ParsedNode>[],
  context: FormatContext<R>,
  currentPluralValue?: PluralValue
): Part<R>[] {
  const result: Part<R>[] = [];
  const append = (value: Part<R>): void => {
    const previous = result[result.length - 1];
    if (typeof previous === 'string' && typeof value === 'string') {
      result[result.length - 1] = previous + value;
    } else {
      result.push(value);
    }
  };

  for (const node of nodes) {
    if (typeof node === 'string') {
      append(node);
      continue;
    }
    if (node === 0) {
      if (currentPluralValue === undefined) {
        throw new TypeError(
          'The plural count is outside a plural or selectordinal branch.'
        );
      }
      append(
        intlCache
          .get('NumberFormat', context.locales)
          .format(currentPluralValue)
      );
      continue;
    }
    const name = node[0];
    switch (node[1]) {
      case undefined: {
        const value = requireValue(context.values, name);
        append(
          isDateValue(value)
            ? intlCache
                .get('DateTimeFormat', context.locales, {
                  dateStyle: 'short',
                  timeStyle: 'short',
                  timeZone: context.timeZone,
                })
                .format(value)
            : plainValueText(value)
        );
        break;
      }
      case 'number': {
        const value = numberValue(name, requireValue(context.values, name));
        const style = node[2];
        // An ICU string's skeleton may also hold a scale.
        const { scale, ...intlOptions }: ExtendedNumberFormatOptions = {
          ...(typeof style === 'string'
            ? (ownOption(NAMED_NUMBER_STYLES, style) ??
              unknownStyle(name, style))
            : style),
          ...formatsOf(context, name),
        };
        if (intlOptions.style === 'currency' && !intlOptions.currency) {
          throw new TypeError(
            `The variable "${name}" is formatted as currency, but no currency was given.`
          );
        }
        const scaledValue = applyScale(value, scale);
        // Intl prints ∞ for a decimal past the largest double; a bigint is exact.
        if (
          typeof scaledValue !== 'bigint' &&
          !Number.isFinite(Number(scaledValue)) &&
          (typeof value !== 'number' || Number.isFinite(value))
        ) {
          throw new RangeError(
            `The variable "${name}" is too large for Intl to format.`
          );
        }
        const formatter = intlCache.get(
          'NumberFormat',
          context.locales,
          intlOptions
        );
        // Intl formats a numbering system it does not have with the locale's.
        const { numberingSystem } = intlOptions;
        if (
          numberingSystem &&
          formatter.resolvedOptions().numberingSystem !== numberingSystem
        ) {
          throw new RangeError(
            `The variable "${name}" has the numbering system "${numberingSystem}", which Intl does not have.`
          );
        }
        append(formatter.format(scaledValue as number));
        break;
      }
      case 'date':
      case 'time': {
        const value = requireValue(context.values, name);
        if (typeof value !== 'number' && !isDateValue(value)) {
          throw new TypeError(
            `The variable "${name}" must be a Date or a number.`
          );
        }
        const isDate = node[1] === 'date';
        const style = node[2];
        // Named styles are ICU's: Intl's dateStyle and timeStyle.
        const named = style ?? DEFAULT_DATE_TIME_STYLE;
        const styleOptions: Intl.DateTimeFormatOptions =
          typeof named === 'string'
            ? DATE_TIME_STYLES.has(named)
              ? { [isDate ? 'dateStyle' : 'timeStyle']: named }
              : unknownStyle(name, named)
            : named;
        const options: Intl.DateTimeFormatOptions = {
          ...styleOptions,
          ...formatsOf(context, name),
        };
        const formatter = intlCache.get('DateTimeFormat', context.locales, {
          ...withLocaleHourPadding(options),
          timeZone: options.timeZone ?? context.timeZone,
        });
        // Intl adds a date to an era or a time zone name with no other field.
        const fields = Object.keys(styleOptions);
        const alone = fields.every(
          (field) => field === 'era' || field === 'timeZoneName'
        );
        if (alone && fields.length > 1) {
          throw new RangeError(
            `The variable "${name}" needs a date or time field beside its era and time zone name.`
          );
        }
        append(
          alone && fields.length
            ? formatter
                .formatToParts(value)
                .filter((part) => part.type === fields[0])
                .map((part) => part.value)
                .join('')
            : formatter.format(value)
        );
        break;
      }
      case 'select': {
        const branches = node[2];
        const value = requireValue(context.values, name);
        if (typeof value !== 'string') {
          throw new TypeError(`The variable "${name}" must be a string.`);
        }
        const branch =
          ownBranch(branches, value, context) ??
          ownBranch(branches, FALLBACK_BRANCH_KEY, context);
        if (!branch) throw invalidSelection(name, value, branches);
        formatNodes(branch, context).forEach(append);
        break;
      }
      case 'plural':
      case 'selectordinal': {
        const [, kind, branches, offset = 0] = node;
        const rawValue = numberValue(name, requireValue(context.values, name));
        const value =
          typeof rawValue === 'bigint' ? rawValue : Number(rawValue);
        // ICU compares the number, so "01" matches `=1`.
        let branch = ownBranch(branches, `=${value}`, context);
        const adjustedValue =
          typeof value === 'bigint' ? value - BigInt(offset) : value - offset;
        if (!branch && hasPluralCategoryOption(branches)) {
          const category = selectCategory(
            getPluralRules(context, kind === 'plural' ? 'cardinal' : 'ordinal'),
            toPluralRulesNumber(adjustedValue)
          );
          branch = ownBranch(branches, category, context);
        }
        branch ??= ownBranch(branches, FALLBACK_BRANCH_KEY, context);
        if (!branch) throw invalidSelection(name, rawValue, branches);
        formatNodes(branch, context, adjustedValue).forEach(append);
        break;
      }
      case 'tag': {
        const formatter = requireValue(context.values, name);
        if (typeof formatter !== 'function') {
          throw new TypeError(`The tag variable "${name}" must be a function.`);
        }
        const children = formatNodes(
          visitedNodes(node[2], context),
          context,
          currentPluralValue
        );
        const formatted = (formatter as MessageTagFormatter<R>)(children);
        if (Array.isArray(formatted)) formatted.forEach(append);
        else append(formatted);
        break;
      }
      default:
        throw new TypeError(
          `The variable "${name}" has the kind "${String(node[1])}", which is not a kind of message tree node.`
        );
    }
  }

  return result;
}

/**
 * Beside an hour, Intl prints two digits for a minute or a second whichever
 * is asked for, but '2-digit' also drops the locale's own padding of the
 * hour: German `::jmm` would be 3:04, where ICU prints 03:04. A '2-digit'
 * hour pads anyway, so it keeps the pattern, which is ICU's: `::HHss` is
 * 03 (second: 5), not 5 (hour: 03).
 */
function withLocaleHourPadding(
  options: Intl.DateTimeFormatOptions
): Intl.DateTimeFormatOptions {
  if (options.hour !== 'numeric') return options;
  return {
    ...options,
    ...(options.minute && { minute: 'numeric' }),
    ...(options.second && { second: 'numeric' }),
  };
}

function formatsOf<R>(
  context: FormatContext<R>,
  name: string
): MessageFormats[string] | undefined {
  return ownOption(context.formats, name);
}

function ownBranch(
  branches: MessageBranches<ParsedNode>,
  key: string,
  context: Pick<FormatContext<unknown>, 'icu'>
): MessageNode<ParsedNode>[] | undefined {
  const branch = ownOption(branches, key);
  return branch === undefined ? undefined : visitedNodes(branch, context);
}

/**
 * The nodes of a message, a selected branch or a tag's children. In a message
 * tree, text without placeholders is a string, never an array, which a tree
 * that was not validated can still hold: rendering it would hide that. The
 * tree built from an ICU string's syntax tree keeps text alone in an array,
 * and an empty array for an empty branch.
 */
function visitedNodes(
  tree: ParsedTree,
  { icu }: Pick<FormatContext<unknown>, 'icu'>
): MessageNode<ParsedNode>[] {
  if (
    !icu &&
    typeof tree !== 'string' &&
    !tree.some((node) => typeof node !== 'string')
  ) {
    throw new TypeError(
      'An array without a placeholder is not a message tree. Text without placeholders is a string.'
    );
  }
  return messageTreeNodes(tree);
}

function plainValueText<R>(value: MessageValue<R>): Part<R> {
  if (value == null) return '';
  return typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'bigint' ||
    typeof value === 'boolean'
    ? String(value)
    : // A value that is not plain is a rich one, kept as a part.
      (value as R);
}

// A Date made in another realm, like an iframe, is no `instanceof Date`.
function isDateValue(value: unknown): value is Date {
  return Object.prototype.toString.call(value) === '[object Date]';
}

function requireValue<R>(
  values: MessageValues<R>,
  name: string
): MessageValue<R> {
  // Own values only, so a name like "toString" is not found on every object.
  if (!Object.prototype.hasOwnProperty.call(values, name)) {
    throw new Error(`No value was provided for the variable "${name}".`);
  }
  return values[name];
}

/**
 * A number as Intl reads one: a number, a bigint, or a decimal string, which
 * keeps every digit. Any other value would print as `NaN` or as `0`.
 */
function numberValue<R>(
  name: string,
  value: MessageValue<R>
): number | bigint | string {
  if (
    typeof value === 'number' ||
    typeof value === 'bigint' ||
    (typeof value === 'string' && DECIMAL_NUMBER.test(value.trim()))
  ) {
    return value;
  }
  throw new TypeError(
    `The variable "${name}" must be a number, a bigint or a numeric string.`
  );
}

/**
 * The value times ICU's `scale`, which ICU multiplies as a decimal. A power
 * of ten moves the decimal point in a string, which Intl reads exactly; as a
 * double, 3 times 0.1 is 0.30000000000000004.
 */
function applyScale<Value>(
  value: Value,
  scale: number | undefined
): Value | number | bigint | string {
  if (scale === undefined) return value;
  const exponent = Math.round(Math.log10(scale));
  // Zero keeps its sign as a number, and needs no exact point.
  const isNumber = typeof value === 'number' && Number.isFinite(value);
  const isDecimalString =
    typeof value === 'string' && DECIMAL_NUMBER.test(value.trim());
  if (
    Number(`1e${exponent}`) === scale &&
    ((isNumber && value !== 0) || typeof value === 'bigint' || isDecimalString)
  ) {
    const [digits, ownExponent = 0] = (
      isNumber ? value.toExponential() : String(value).trim()
    ).split(/e/i);
    return `${digits}e${Number(ownExponent) + exponent}`;
  }
  if (typeof value === 'bigint') {
    if (!Number.isInteger(scale)) {
      throw new RangeError(
        `Cannot apply fractional scale ${scale} to a bigint value.`
      );
    }
    return value * BigInt(scale);
  }
  return Number(value) * scale;
}

function getPluralRules<R>(
  context: FormatContext<R>,
  type: Intl.PluralRuleType
): Intl.PluralRules {
  // oxlint-disable-next-line no-restricted-properties -- a feature check builds no instance
  if (typeof Intl.PluralRules !== 'function') {
    const error = new Error(
      'Intl.PluralRules is not available in this environment.\n' +
        'Try polyfilling it using "@formatjs/intl-pluralrules"\n'
    ) as Error & { code: string; originalMessage: string };
    error.code = 'MISSING_INTL_API';
    error.originalMessage = context.icu;
    throw error;
  }
  return intlCache.get('PluralRules', context.locales, { type });
}

// The category of each number a set of rules was asked for. A count renders again and again, and a polyfilled Intl.PluralRules, which Hermes needs, works each answer out in JavaScript.
const categories = new WeakMap<
  Intl.PluralRules,
  Map<number, Intl.LDMLPluralRule>
>();
// Counts are not a fixed set, so how many each set of rules keeps is bounded.
const MAX_CATEGORIES = 256;

function selectCategory(
  rules: Intl.PluralRules,
  value: number
): Intl.LDMLPluralRule {
  let known = categories.get(rules);
  if (!known) categories.set(rules, (known = new Map()));
  let category = known.get(value);
  if (category === undefined) {
    category = rules.select(value);
    if (known.size >= MAX_CATEGORIES) known.clear();
    known.set(value, category);
  }
  return category;
}

export function toPluralRulesNumber(value: PluralValue): number {
  const numberValue = Number(value);
  if (typeof value === 'bigint' && Math.abs(numberValue) > 0x1fffffffffffff) {
    throw new RangeError(
      `Cannot select a plural category for bigint ${value} outside the safe integer range.`
    );
  }
  return numberValue;
}

function hasPluralCategoryOption(options: Record<string, unknown>): boolean {
  return Object.keys(options).some(isPluralCategoryKey);
}

function ownOption<T>(options: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(options, key)
    ? options[key]
    : undefined;
}

// ICU reads any other style as a pattern, like `#,##0.00` or `yyyy-MM-dd`,
// which Intl cannot format.
function unknownStyle(name: string, style: string): never {
  throw new RangeError(
    `The variable "${name}" has the style "${style}", which is not an ICU style name. ICU patterns are not supported; write a skeleton, like ::.00 or ::yMMMd.`
  );
}

function invalidSelection(
  name: string,
  value: unknown,
  options: Record<string, unknown>
): RangeError {
  return new RangeError(
    `The variable "${name}" value ${JSON.stringify(String(value))} did not match any of: ${Object.keys(options).join(', ')}.`
  );
}
