import type { MessageTree } from '@generaltranslation/icu';
import { fieldsFor, identifier } from '../generate/render.js';
import { fieldName } from '../generate/methods.js';
import { hasOneArgument, literal, startsWith, type Token } from './tokens.js';
import { tagBindings } from './tagBindings.js';

type Fail = (reason: string, fix?: string) => never;

export type InlineMethod = {
  name: string;
  inline: 'format' | 'plural' | 'ordinal';
  texts: string[];
  bindings: string[];
  branches?: string[];
  fractional?: boolean;
};

const categories = ['zero', 'one', 'two', 'few', 'many', 'other'];
const translatorHelpers = new Set([
  'language',
  'is_rtl',
  'properties',
  'render',
  'load',
  'pack_path',
  'has_pack',
]);

function checkIdentifier(name: string, fail: Fail, method = false) {
  try {
    if (method) fieldName(name);
    else identifier(name);
  } catch (error) {
    fail(
      error instanceof Error
        ? error.message
        : `Choose a Blood identifier for "${name}"`
    );
  }
}

function namedArguments(tokens: Token[], fail: Fail) {
  const named = new Map<string, Token[]>();
  for (let i = 0; i < tokens.length;) {
    const key = tokens[i]!.text;
    if (tokens[i + 1]?.text !== ':')
      fail('Expected a named Blood message argument');
    checkIdentifier(key, fail);
    if (named.has(key)) fail(`Duplicate Blood message argument "${key}"`);
    const start = i + 2;
    i = start;
    while (i < tokens.length && tokens[i]?.text !== ',') i++;
    if (i === start) fail(`Missing value for "${key}"`);
    named.set(key, tokens.slice(start, i));
    i++;
  }
  return named;
}

function exactValue(key: string) {
  return Number(key.slice(3).replace(/^neg_/, '-'));
}

// A method invocation with just named arguments already has a declaration.
// A positional template or count introduces the method at this call site.
export function inlineMethod(
  name: string,
  args: Token[],
  fail: Fail
): InlineMethod | undefined {
  if (!args.length || args[1]?.text === ':' || translatorHelpers.has(name))
    return;
  checkIdentifier(name, fail, true);
  const comma = args.findIndex((arg) => arg.text === ',');
  const first = args.slice(0, comma < 0 ? undefined : comma);
  const named = namedArguments(comma < 0 ? [] : args.slice(comma + 1), fail);
  const template = first.length === 1 ? literal(first[0]) : undefined;
  if (template !== undefined) {
    return {
      name,
      inline: 'format',
      texts: [template],
      bindings: [...named.keys()],
    };
  }
  const ordinal = startsWith(first, 0, 'gt', '.', 'ordinal', '(');
  const fractional = startsWith(first, 0, 'gt', '.', 'fractional', '(');
  if (ordinal || fractional) {
    const value = first[3]?.body ?? [];
    if (first.length !== 4 || !hasOneArgument(value))
      fail(`gt.${first[2]!.text} needs one count`);
    if (
      (value.length === 4 || (value.length === 5 && value[4]?.text === ',')) &&
      startsWith(value, 0, 'gt', '.', ordinal ? 'fractional' : 'ordinal', '(')
    )
      fail(
        'A fractional Blood count cannot be used for selectordinal',
        'Pass an integer to gt.ordinal'
      );
  }
  if (!first.length) fail('Missing Blood plural count');
  const exacts: string[] = [];
  for (const key of named.keys()) {
    if (!key.startsWith('eq_')) continue;
    if (
      !/^eq_(0|(?:neg_)?[1-9]\d*)$/.test(key) ||
      !Number.isSafeInteger(exactValue(key))
    )
      fail(
        `Invalid exact plural selector "${key}"`,
        'Use eq_0 for zero, eq_1 for one or eq_neg_1 for negative one'
      );
    exacts.push(key);
  }
  const rules = categories.filter((key) => named.has(key));
  if (
    !ordinal &&
    !fractional &&
    !rules.length &&
    !exacts.length &&
    !named.has('offset')
  )
    fail('A Blood message needs a literal ICU template or plural branches');
  if (!named.has('other')) fail('A Blood plural needs an "other" branch');
  if (named.has('count')) fail('The first argument already supplies "count"');
  // Stable ICU order keeps identical calls together even if named arguments move.
  const branches = [
    ...exacts.sort((a, b) => exactValue(a) - exactValue(b)),
    ...rules,
  ];
  const parts = branches.map((key) => {
    const value = named.get(key)!;
    const text = value.length === 1 ? literal(value[0]) : undefined;
    if (text === undefined)
      return fail(`Blood plural branch "${key}" needs a literal ICU string`);
    named.delete(key);
    const selector = key.startsWith('eq_') ? '=' + exactValue(key) : key;
    return `${selector} {${text}}`;
  });
  const offset = named.get('offset');
  if (offset) {
    const value = offset[0]?.text ?? '';
    if (
      offset.length !== 1 ||
      !/^\d(?:_?\d)*$/.test(value) ||
      !Number.isSafeInteger(Number(value.replaceAll('_', '')))
    )
      fail('Blood plural offset must be a nonnegative integer literal');
    named.delete('offset');
    branches.unshift('offset');
    parts.unshift('offset:' + Number(value.replaceAll('_', '')));
  }
  const kind = ordinal ? 'selectordinal' : 'plural';
  return {
    name,
    inline: ordinal ? 'ordinal' : 'plural',
    texts: [`{count, ${kind}, ${parts.join(' ')}}`],
    bindings: ['count', ...named.keys()],
    branches,
    ...(fractional && { fractional: true }),
  };
}

export function validateBindings(
  tree: MessageTree,
  bindings: string[],
  branches?: string[],
  links = false
) {
  const fields = fieldsFor(tree);
  const expected = new Set(fields.keys());
  if (branches) {
    const node = tree[0];
    if (
      tree.length !== 1 ||
      !Array.isArray(node) ||
      (node[1] !== 'plural' && node[1] !== 'selectordinal') ||
      Object.keys(node[2]).length !==
        branches.filter((key) => key !== 'offset').length
    )
      throw new Error('Unbalanced ICU syntax in a Blood plural branch');
  }
  if (links) {
    const used = [...fields.keys()].filter(
      (key) => !branches || key !== 'count'
    );
    const tags = tagBindings(tree, [...used, ...(branches ?? [])]);
    if (!tags.size) throw new Error('A _links method needs a rich text tag');
    for (const key of tags.values()) expected.add(key);
  }
  for (const name of bindings) {
    if (!expected.has(name))
      throw new Error(
        branches
          ? `Unknown plural branch or unused argument "${name}"`
          : `Unused Blood message argument "${name}"`
      );
  }
  for (const name of expected) {
    if (!bindings.includes(name))
      throw new Error(`Missing Blood message argument "${name}"`);
  }
}
