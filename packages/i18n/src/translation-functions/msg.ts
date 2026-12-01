import {
  isMessageTree,
  type MessageTree,
  type MessageFormats,
} from '@generaltranslation/icu';
import {
  DATE_TIME_CONTEXT_OPTIONS,
  NUMBER_CONTEXT_OPTIONS,
} from '@generaltranslation/icu/internal';
import type { MessageTreeHashMetadata } from 'generaltranslation/id';
import { buildSiteMessage, withSiteHash } from './buildMessage';
import { isTemplateStringsArray, type GTOptions } from './gt';
import type { CheckHoles } from './placeholders';
import { hashMessageTree, type MessageTreeMetadata } from './renderMessage';

// A formatting option as isMsg vouches for it: a string, number or boolean, not one of the values Intl allows.
type Unchecked<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends boolean
      ? boolean
      : T;
type UncheckedContext<C> = C extends unknown
  ? {
      // `useGrouping` is named here because an Intl library before ES2023 types it as a boolean only.
      readonly [K in keyof C]?:
        | (K extends 'useGrouping' ? string | boolean : Unchecked<C[K]>)
        | undefined;
    }
  : never;

/**
 * A message from msg() with values or options, rendered later by m(). Values
 * stay as they were captured, and it is a plain object, so a server component
 * can pass it to a client component.
 */
export type Msg = MessageTreeHashMetadata & {
  tree: MessageTree;
  values: Record<string, unknown>;
  /**
   * Formatting context of formatted arguments, keyed by name; `{}` when
   * none. Its type holds no message option, which would change the rendered
   * message without changing its tree or hash, and types each option by its
   * kind of value: Intl checks the value itself when `m()` renders.
   */
  formats: Readonly<Record<string, UncheckedContext<MessageFormats[string]>>>;
  $_hash: string;
};

type MsgTag = <const H extends readonly unknown[]>(
  strings: TemplateStringsArray,
  ...holes: CheckHoles<H>
) => string | Msg;

/**
 * Registers a message to translate later with `m`. A string, or a template
 * without values or options, is returned as the string, which is literal
 * text. Any other template is returned as a Msg with its captured values.
 *
 * For a message whose values arrive later, such as a count for `plural()` or
 * a string for `select()`, return the msg from a function that takes them:
 * `plural()` types its count as `number | bigint` and `select()` its value as
 * a string, so strict TypeScript rejects `undefined` there. `m` can still
 * override a named value through its `values`, and a plural or select picks
 * its branch from the override.
 *
 * @example
 * const label = msg('Save');
 * const greeting = msg`Hello, ${{ name }}!`;
 * const button = msg({ context: 'button' })`Save`;
 * const files = (count: number) =>
 *   msg`${plural({ count }, { one: 'One file', other: part`${n} files` })}`;
 * m(greeting);
 * m(files(count));
 */
export function msg<const T extends string>(message: T): T;
export function msg<const H extends readonly unknown[]>(
  strings: TemplateStringsArray,
  ...holes: CheckHoles<H>
): string | Msg;
export function msg(options: GTOptions): MsgTag;
export function msg(
  first: string | TemplateStringsArray | GTOptions,
  ...holes: unknown[]
): string | Msg | MsgTag {
  if (typeof first === 'string') return first;
  if (isTemplateStringsArray(first)) return fromTemplate(first, holes, {});
  return ((strings: TemplateStringsArray, ...nested: unknown[]) =>
    fromTemplate(strings, nested, first)) as MsgTag;
}

// Plain text stays a string, so msg`Save` reads the same before and after the
// compiler injects `$_hash`; variables or a key-changing option make a Msg.
function fromTemplate(
  strings: TemplateStringsArray,
  holes: unknown[],
  // The compiler passes `$_hash`, which public options leave out.
  { context, maxChars, requiresReview, $_hash }: MessageTreeMetadata
): string | Msg {
  if (
    holes.length === 0 &&
    context === undefined &&
    maxChars == null &&
    requiresReview !== true
  ) {
    return strings[0];
  }
  const { tree, values, formats, site } = buildSiteMessage(strings, holes);
  const metadata = { context, maxChars, requiresReview };
  const keyed = { ...metadata, $_hash };
  return {
    // The call site keeps its tree and formats for the next call, so each msg gets its own copy.
    tree: site ? copy(tree) : tree,
    // A plain object: React rejects null-prototype objects as props.
    values: { ...values },
    formats: site ? copy(formats) : formats,
    // A msg made on every render, as one returned from a function, is hashed once at its call site.
    $_hash:
      (site && withSiteHash(site, keyed).$_hash) ??
      hashMessageTree(tree, keyed),
    ...metadata,
  };
}

function copy<T>(value: T): T {
  if (Array.isArray(value)) return value.map(copy) as T;
  if (typeof value !== 'object' || value === null) return value;
  // fromEntries defines own properties, so a branch named `__proto__` stays one.
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, copy(entry)])
  ) as T;
}

/**
 * Whether a value has the shape of a Msg, such as one received as a prop, as
 * JSON or from storage. It checks structure only: it does not prove the value
 * came from `msg()`, or that its values suit its formats when `m()` renders
 * it. It checks the name and type of each formatting option, not its value:
 * `{ hourCycle: 'h13' }` passes, and Intl rejects it with a `RangeError` when
 * `m()` renders the message.
 *
 * `msg('Save')` returns a string, which is not a Msg; to accept anything
 * `msg()` returns, check `typeof value === 'string' || isMsg(value)`.
 */
export function isMsg(value: unknown): value is Msg {
  if (typeof value !== 'object' || value === null) return false;
  const { tree, values, formats, $_hash, context, maxChars, requiresReview } =
    value as Record<string, unknown>;
  return (
    isMessageTree(tree) &&
    isRecord(values) &&
    isRecord(formats) &&
    Object.values(formats).every(isFormattingContext) &&
    typeof $_hash === 'string' &&
    (context === undefined || typeof context === 'string') &&
    (requiresReview === undefined || typeof requiresReview === 'boolean') &&
    (maxChars === undefined || Number.isFinite(maxChars))
  );
}

const CONTEXT_OPTIONS: ReadonlySet<string> = new Set([
  ...NUMBER_CONTEXT_OPTIONS,
  ...DATE_TIME_CONTEXT_OPTIONS,
  'scale',
]);

const NUMBER_VALUED_CONTEXT_OPTIONS: ReadonlySet<string> = new Set([
  'minimumIntegerDigits',
  'minimumFractionDigits',
  'maximumFractionDigits',
  'minimumSignificantDigits',
  'maximumSignificantDigits',
  'roundingIncrement',
  'scale',
]);

// Checks the option types of MessageFormattingContext; Intl checks their values when m() renders.
function isFormattingContext(value: unknown): boolean {
  return (
    isRecord(value) &&
    Object.entries(value).every(
      ([key, option]) =>
        CONTEXT_OPTIONS.has(key) &&
        (option === undefined ||
          typeof option === contextOptionType(key) ||
          (key === 'useGrouping' && typeof option === 'string'))
    )
  );
}

function contextOptionType(key: string): string {
  if (NUMBER_VALUED_CONTEXT_OPTIONS.has(key)) return 'number';
  return key === 'hour12' || key === 'useGrouping' ? 'boolean' : 'string';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
