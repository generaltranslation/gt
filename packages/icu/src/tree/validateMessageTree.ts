import {
  DATE_FIELD_OPTIONS,
  DATE_TIME_CONTEXT_OPTIONS,
  DATE_TIME_FIELD_SYMBOLS,
  DATE_TIME_STYLE_NAMES,
  NUMBER_CONTEXT_OPTIONS,
  NUMBER_MESSAGE_OPTIONS,
  NUMBER_STYLE_NAMES,
  TIME_FIELD_OPTIONS,
} from '../settings/formatOptions';
import {
  FALLBACK_BRANCH_KEY,
  isArgumentName,
  isExactKey,
  isTagName,
  MAX_NESTING_DEPTH,
} from '../settings/syntax';
import type { FormattedNode, MessageTree } from './messageTree';

export interface MessageTreeValidationOptions {
  /**
   * Deepest allowed nesting of branches and tag children, whatever they
   * hold: one that is only text, or empty, is a level too, as the parser
   * counts it. Defaults to 64.
   */
  maxDepth?: number;
  /**
   * Most nodes plus select/plural branches allowed in the whole tree.
   * Defaults to 10,000.
   */
  maxNodes?: number;
}

export interface MessageTreeValidationError {
  /** Keys and indexes from the root to the invalid value. */
  path: (string | number)[];
  message: string;
}

type Path = MessageTreeValidationError['path'];

interface WalkState {
  maxDepth: number;
  maxNodes: number;
  nodes: number;
}

/**
 * Returns the first structural problem in an untrusted message tree, such as
 * catalog JSON, or `undefined` when it is a valid tree. A message has one
 * valid tree, apart from the order of keys, so a valid tree has the key its
 * message is looked up by.
 *
 * Beyond its shape, a valid tree has an `other` branch in every select and
 * plural, the count only where a plural is in scope, and names, keys and
 * offsets that ICU can write and read back.
 */
export function validateMessageTree(
  value: unknown,
  options: MessageTreeValidationOptions = {}
): MessageTreeValidationError | undefined {
  const error = checkTree(value, options);
  if (!error) return undefined;
  const [path, reason, detail] = error;
  switch (reason) {
    case 'depth':
      return { path, message: `nesting deeper than ${detail} levels` };
    case 'budget':
      return { path, message: `more than ${detail} nodes and branches` };
    case 'style':
      return { path, message: detail };
    default:
      return { path, message: messages[reason] };
  }
}

export function isMessageTree(
  value: unknown,
  options?: MessageTreeValidationOptions
): value is MessageTree {
  return checkTree(value, options) === undefined;
}

// Only validateMessageTree reads these diagnostics, so isMessageTree can ship without them.
const messages = {
  tree: 'expected text or an array of nodes',
  emptyText: 'expected text; leave out empty text',
  adjacentText: 'expected a placeholder; write adjacent text as one string',
  text: 'expected a string for text without placeholders',
  count: 'expected 0, the plural count, only in a plural branch',
  node: 'expected text, 0, or a placeholder array',
  name: 'expected a variable name',
  tagName: 'expected an ICU tag name',
  variableName: 'expected an ICU variable name',
  entries: 'expected no more entries',
  offset: 'expected a safe integer',
  zeroOffset: 'leave out an offset of 0',
  exactKey: 'expected = and a safe integer as JavaScript writes it, like =1',
  kind: 'unknown placeholder kind',
  branches: 'expected an object',
  branchKey: 'expected an ICU branch key',
  other: 'expected an other branch',
};

type Issue =
  | [path: Path, reason: keyof typeof messages]
  | [path: Path, reason: 'depth' | 'budget', limit: number]
  | [path: Path, reason: 'style', message: string];

function checkTree(
  value: unknown,
  {
    maxDepth = MAX_NESTING_DEPTH,
    maxNodes = 10_000,
  }: MessageTreeValidationOptions = {}
): Issue | undefined {
  return treeError(value, [], 0, { maxDepth, maxNodes, nodes: 0 }, false);
}

function treeError(
  value: unknown,
  path: Path,
  depth: number,
  state: WalkState,
  inPlural: boolean
): Issue | undefined {
  // Before text returns: the parser counts a level that holds only text, so a tree must too to print and read back.
  if (depth > state.maxDepth) {
    return [path, 'depth', state.maxDepth];
  }
  if (typeof value === 'string') return undefined;
  if (!Array.isArray(value)) return [path, 'tree'];
  let hasPlaceholder = false;
  for (let index = 0; index < value.length; index++) {
    if (++state.nodes > state.maxNodes) {
      return [[...path, index], 'budget', state.maxNodes];
    }
    const node: unknown = value[index];
    if (typeof node === 'string') {
      if (node === '') return [[...path, index], 'emptyText'];
      if (typeof value[index - 1] === 'string') {
        return [[...path, index], 'adjacentText'];
      }
    } else {
      hasPlaceholder = true;
      const error = nodeError(node, [...path, index], depth, state, inPlural);
      if (error) return error;
    }
  }
  return hasPlaceholder ? undefined : [path, 'text'];
}

function nodeError(
  node: unknown,
  path: Path,
  depth: number,
  state: WalkState,
  inPlural: boolean
): Issue | undefined {
  if (node === 0) {
    // Outside a plural, ICU reads `#` as text, so the count would not print back.
    return inPlural ? undefined : [path, 'count'];
  }
  if (!Array.isArray(node)) return [path, 'node'];
  if (typeof node[0] !== 'string') return [[...path, 0], 'name'];
  // The tree is printed as ICU for translation, so a name must parse back.
  if (node[1] === 'tag' ? !isTagName(node[0]) : !isArgumentName(node[0])) {
    return [[...path, 0], node[1] === 'tag' ? 'tagName' : 'variableName'];
  }
  if (node.length === 1) return undefined;
  const error = kindError(node, path, depth, state, inPlural);
  if (error) return error;
  const entries = node[1] === 'plural' || node[1] === 'selectordinal' ? 4 : 3;
  return node.length > entries ? [[...path, entries], 'entries'] : undefined;
}

function kindError(
  node: unknown[],
  path: Path,
  depth: number,
  state: WalkState,
  inPlural: boolean
): Issue | undefined {
  switch (node[1]) {
    case 'number':
    case 'date':
    case 'time': {
      const problem = styleProblem(node[1], node[2]);
      if (!problem) return undefined;
      const stylePath = [...path, 2];
      if (problem.key !== undefined) stylePath.push(problem.key);
      return [stylePath, 'style', problem.message];
    }
    case 'select':
      // Like ICU, a select has no count, even inside a plural.
      return branchesError(node[2], [...path, 2], depth, state, false);
    case 'plural':
    case 'selectordinal': {
      const offset: unknown = node[3];
      // As the parser reads it: ICU's offset is a count of things.
      if (offset !== undefined && !Number.isSafeInteger(offset)) {
        return [[...path, 3], 'offset'];
      }
      if (offset === 0) {
        return [[...path, 3], 'zeroOffset'];
      }
      // A plural matches `=N` by number, so `=01` would match nothing.
      const inexact = isRecord(node[2])
        ? Object.keys(node[2]).find((key) => key[0] === '=' && !isExactKey(key))
        : undefined;
      if (inexact !== undefined) {
        return [[...path, 2, inexact], 'exactKey'];
      }
      return branchesError(node[2], [...path, 2], depth, state, true);
    }
    case 'tag':
      return treeError(node[2], [...path, 2], depth + 1, state, inPlural);
    default:
      return [[...path, 1], 'kind'];
  }
}

type FormattedKind = FormattedNode[1];

/**
 * A number, date or time node from a style that is not checked yet, such as
 * one read from ICU text or from call options. `fail` makes the error from
 * why the style is not one a tree holds.
 */
export function formattedNode(
  name: string,
  kind: FormattedKind,
  style: unknown,
  fail: (reason: string) => Error
): FormattedNode {
  const problem = styleProblem(kind, style);
  if (problem) throw fail(problem.message);
  // The check above is what makes the style one of its kind.
  return (
    style === undefined ? [name, kind] : [name, kind, style]
  ) as FormattedNode;
}

/**
 * Why `style` is not a style a tree holds for a `kind` placeholder, and the
 * option at fault, or undefined. A tree holds only what ICU spells, so
 * formatting context such as a currency or `timeZone` is rejected.
 */
export function styleProblem(
  kind: FormattedKind,
  style: unknown
): { key?: string; message: string } | undefined {
  if (style === undefined) return undefined;
  if (typeof style === 'string') {
    const names: readonly string[] =
      kind === 'number' ? NUMBER_STYLE_NAMES : DATE_TIME_STYLE_NAMES;
    return names.includes(style)
      ? undefined
      : { message: `expected a style name: ${names.join(', ')}` };
  }
  if (!isRecord(style)) {
    return { message: 'expected a style name or Intl options' };
  }
  // `{}` would print and read back as no style, which formats differently.
  if (!Object.keys(style).length) {
    return { message: 'expected options; leave out an empty style' };
  }
  const contextOptions: readonly string[] =
    kind === 'number' ? NUMBER_CONTEXT_OPTIONS : DATE_TIME_CONTEXT_OPTIONS;
  const fields: readonly string[] =
    kind === 'number'
      ? NUMBER_MESSAGE_OPTIONS
      : kind === 'date'
        ? DATE_FIELD_OPTIONS
        : TIME_FIELD_OPTIONS;
  for (const key of Object.keys(style)) {
    if (fields.includes(key)) continue;
    const message = contextOptions.includes(key)
      ? `"${key}" is formatting context, which a message tree does not hold`
      : key === 'style'
        ? `"${key}" is written as a style name, like "medium"`
        : `a ${kind} has no "${key}" option`;
    return { key, message };
  }
  if (kind === 'number') {
    if (own(style, 'style') !== 'unit') {
      return { key: 'style', message: 'expected "unit"' };
    }
    const unit = own(style, 'unit');
    return typeof unit === 'string' && UNIT_IDENTIFIER.test(unit)
      ? undefined
      : { key: 'unit', message: 'expected a unit such as "kilometer"' };
  }
  for (const key of Object.keys(style)) {
    const symbols: Record<string, string> =
      DATE_TIME_FIELD_SYMBOLS[key as keyof typeof DATE_TIME_FIELD_SYMBOLS];
    const value = own(style, key);
    const type = key === 'fractionalSecondDigits' ? 'number' : 'string';
    if (typeof value !== type || !own(symbols, String(value))) {
      return {
        key,
        message: `expected one of: ${Object.keys(symbols).join(', ')}`,
      };
    }
  }
  return undefined;
}

// Intl's unit identifiers, like `kilometer-per-hour`; printed in `::unit/…`.
const UNIT_IDENTIFIER = /^[a-z]+(?:-[a-z]+)*$/;

function branchesError(
  branches: unknown,
  path: Path,
  depth: number,
  state: WalkState,
  isPlural: boolean
): Issue | undefined {
  if (!isRecord(branches)) return [path, 'branches'];
  const keys = Object.keys(branches);
  // Branches count toward the budget, so empty branches cannot bypass it.
  const remaining = state.maxNodes - state.nodes;
  // Floored because a fractional `maxNodes` leaves a fractional remainder.
  const overBudgetKey = keys[Math.floor(remaining)];
  if (overBudgetKey !== undefined) {
    return [[...path, overBudgetKey], 'budget', state.maxNodes];
  }
  state.nodes += keys.length;
  for (const key of keys) {
    // Like names, keys must parse back; a plural also has exact `=N` keys.
    if (!isArgumentName(key) && !(isPlural && isExactKey(key))) {
      return [[...path, key], 'branchKey'];
    }
    const error = treeError(
      branches[key],
      [...path, key],
      depth + 1,
      state,
      isPlural
    );
    if (error) return error;
  }
  // Without it, a value that matches no branch cannot be formatted.
  return keys.includes(FALLBACK_BRANCH_KEY) ? undefined : [path, 'other'];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Own properties only, so a polluted Object.prototype cannot fill in fields.
function own(record: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(record, key)
    ? record[key]
    : undefined;
}
