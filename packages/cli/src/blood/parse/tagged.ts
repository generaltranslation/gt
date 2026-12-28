import { icuToMessage } from '@generaltranslation/icu/convert';
import { fieldsFor } from '../generate/render.js';
import { literal, startsWith, type Token } from './tokens.js';

type Fail = (message: string, fix?: string) => never;
type Slot = 'str' | 'i64';
export const categories = [
  'eq_0',
  'zero',
  'one',
  'two',
  'few',
  'many',
  'other',
];

function escapeText(text: string) {
  // Consecutive pieces of quoted ICU syntax must share one pair of quotes.
  return text.replace(/'|[{}<][{}<']*/g, (run) =>
    run === "'" ? "''" : "'" + run.replaceAll("'", "''") + "'"
  );
}

function choice(name: string, expression: Token[], fail: Fail) {
  const kind = expression[2]!.text;
  const body = expression[3]?.body;
  if (expression.length !== 4 || expression[3]?.text !== '{' || !body)
    return fail(`Expected t.${kind} { n: count, other: "# items" }`);

  const fields = new Map<string, string>();
  for (let i = 0; i < body.length;) {
    const field = body[i++]!.text;
    if (field !== 'n' && !categories.includes(field))
      fail(`Unknown t.${kind} field "${field}"`);
    if (fields.has(field)) fail(`Duplicate t.${kind} field "${field}"`);
    if (field === 'n' && body[i]?.text !== ':') {
      fields.set(field, '');
    } else {
      if (body[i++]?.text !== ':')
        fail(`Missing t.${kind} value for "${field}"`);
      const start = i;
      while (
        i < body.length &&
        body[i]?.text !== ',' &&
        body[i + 1]?.text !== ':' &&
        !(field !== 'n' && i > start && body[i]?.text === 'n')
      )
        i++;
      if (start === i) fail(`Missing t.${kind} value for "${field}"`);
      if (field === 'n') {
        // The Blood compiler checks the count expression against the i64 field.
        fields.set(field, '');
      } else {
        const value = i === start + 1 ? literal(body[start]) : undefined;
        if (value === undefined)
          return fail(
            `The "${field}" branch of t.${kind} needs a literal string`
          );
        if (!value && field !== 'other')
          fail(`The "${field}" branch of t.${kind} cannot be empty`);
        fields.set(field, value);
      }
    }
    if (body[i]?.text === ',') i++;
  }
  if (!fields.has('n')) fail(`t.${kind} needs a numeric "n" field`);
  if (!fields.has('other')) fail(`t.${kind} needs an "other" branch`);

  const ordinal = kind === 'Ordinal';
  const type = ordinal ? 'selectordinal' : 'plural';
  const present = categories.filter((key) => fields.has(key));
  const branches = present.map(
    (key) => `${key === 'eq_0' ? '=0' : key} {${fields.get(key)}}`
  );
  const source = `{${name}, ${type}, ${branches.join(' ')}}`;
  try {
    const { tree } = icuToMessage(source);
    const first = tree[0];
    if (
      tree.length !== 1 ||
      !Array.isArray(first) ||
      first[1] !== type ||
      Object.keys(first[2]).length !== present.length ||
      fieldsFor(tree).size !== 1 ||
      Object.values(first[2]).some(
        (branch) => Array.isArray(branch) && branch.some(Array.isArray)
      )
    )
      throw new Error('Branches accept text and # for the count');
  } catch (error) {
    fail(
      `Invalid t.${kind} branch`,
      error instanceof Error ? error.message : undefined
    );
  }

  const key = [
    ordinal ? 'o' : 'p',
    ...categories.map((key) => fields.get(key) ?? ''),
  ];
  return { source, key };
}

/** Infer the catalog tree and runtime lookup key without evaluating user code. */
export function tagged(
  token: Token,
  fail: Fail
): { source: string; key: string[]; slots: Slot[] } {
  if (!token.parts?.length)
    return fail('Expected an interpolated Blood string');
  const slots: Slot[] = [];
  let source = '';
  const key: string[] = [];
  for (const part of token.parts) {
    if (typeof part === 'string') {
      source += escapeText(part);
      key.push(part);
      continue;
    }
    if (!part.length) fail('Expected an expression in a Blood interpolation');
    const name = 'v' + slots.length;
    if (
      startsWith(part, 0, 't', '.', 'Plural') ||
      startsWith(part, 0, 't', '.', 'Ordinal')
    ) {
      const message = choice(name, part, fail);
      source += message.source;
      key.push(...message.key);
      slots.push('i64');
    } else {
      source += '{' + name + '}';
      key.push('v');
      slots.push('str');
    }
  }
  return { source, key, slots };
}
