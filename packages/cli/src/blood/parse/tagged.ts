import { MAX_MESSAGE_VARIANTS } from 'generaltranslation/internal';
import { messageVariants } from './derive.js';
import { icuToMessage } from '@generaltranslation/icu/convert';
import { forEachPlaceholder } from '@generaltranslation/icu/internal';
import {
  literal,
  startsWith,
  type Fail,
  type LiteralText,
  type Token,
} from './tokens.js';

type Slot = 'str' | 'i64' | 'f64';
type Shape = { kind?: string; selectors?: string[] };
// Each t.part has its own lookup key. Its values still belong to the
// surrounding GT message in canonical branch order.
type Key = (string | Key)[];
export type Tagged = {
  source: string;
  key: Key;
  slots: Slot[];
  exact?: string[];
  helpers?: string[];
};
export const categories = [
  'eq_0',
  'zero',
  'one',
  'two',
  'few',
  'many',
  'other',
];

function escapeText(text: string, inBranch = false) {
  // Consecutive pieces of quoted ICU syntax must share one pair of quotes.
  // In a plural, only the typed t.COUNT hole generates the ICU pound.
  const syntax = inBranch ? /'|[{}<#][{}<#']*/g : /'|[{}<][{}<']*/g;
  return text.replace(syntax, (run) =>
    run === "'" ? "''" : "'" + run.replaceAll("'", "''") + "'"
  );
}

const choiceKind = /^(?:Plural|Ordinal|Fractional)$/;
export function isChoiceCall(name: string) {
  return name === 'plural' || name === 'ordinal' || name === 'fractional';
}

const formatters = ['num', 'currency', 'unit', 'date', 'time'];

export function isTagHelper(name: string): boolean {
  return (
    choiceKind.test(name) ||
    formatters.includes(name) ||
    name === 'derive' ||
    name === 'part'
  );
}

function selector(field: string) {
  return field.startsWith('eq_')
    ? '=' + field.slice(3).replace(/^neg_/, '-')
    : field;
}

// The fixed list is short. Suggest an unambiguous insertion, deletion,
// substitution or transposition without guessing at an exact selector.
function fieldHint(field: string) {
  const possible = ['n', ...categories].filter((name) => {
    const [a, b] = name.length < field.length ? [name, field] : [field, name];
    if (b.length - a.length > 1) return false;
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    if (a.length !== b.length) return a.slice(i) === b.slice(i + 1);
    return (
      a.slice(i + 1) === b.slice(i + 1) ||
      (a[i] === b[i + 1] &&
        a[i + 1] === b[i] &&
        a.slice(i + 2) === b.slice(i + 2))
    );
  });
  return possible.length === 1
    ? `Did you mean "${possible[0]}"?`
    : 'Use n, zero, one, two, few, many, other or an exact selector such as eq_0';
}

function choiceFields(kind: string, expression: Token[], fail: Fail) {
  const direct = isChoiceCall(kind);
  const body = expression[3]?.body;
  if (
    expression.length !== 4 ||
    expression[3]?.text !== (direct ? '(' : '{') ||
    !body
  )
    return fail(
      direct
        ? `Expected t.${kind}(count, other: "Items")`
        : `Expected t.${kind} { n: count, other: "Items" }`,
      undefined,
      expression[0]
    );

  const fields = new Map<string, Token[]>();
  const extras: string[] = [];
  let i = 0;
  if (direct) {
    // Blood packs the named arguments after the count into a single record.
    // The tokenizer already groups calls, blocks and brackets in the count.
    const comma = body.findIndex((t) => t.text === ',');
    const count = comma === -1 ? body : body.slice(0, comma);
    if (!count.length || count.some((t) => t.text === ':'))
      fail(
        `t.${kind} needs a positional count`,
        `Write t.${kind}(count, one: "One", other: "Many")`,
        body[0] ?? expression[0]
      );
    fields.set('n', count);
    i = count.length + 1;
  }
  for (; i < body.length;) {
    const fieldToken = body[i++]!;
    const field = fieldToken.text;
    if (direct && field === 'n')
      fail(
        `t.${kind} already has a count`,
        'Remove the extra n field',
        fieldToken
      );
    if (field !== 'n' && !categories.includes(field)) {
      if (!field.startsWith('eq_'))
        fail(
          `Unknown t.${kind} field "${field}"`,
          fieldHint(field),
          fieldToken
        );
      if (
        !/^eq_(?:neg_)?[1-9]\d*$/.test(field) ||
        !Number.isSafeInteger(Number(selector(field).slice(1)))
      )
        fail(
          `Invalid exact plural selector "${field}"`,
          'Use eq_0, eq_1 or eq_neg_1 with a safe decimal integer',
          fieldToken
        );
      extras.push(field);
    }
    if (fields.has(field))
      fail(
        `Duplicate t.${kind} field "${field}"`,
        `Keep a single "${field}" field`,
        fieldToken
      );
    if (field === 'n' && body[i]?.text !== ':') {
      fields.set(field, []);
    } else {
      if (body[i++]?.text !== ':')
        fail(`Missing t.${kind} value for "${field}"`, undefined, fieldToken);
      const start = i;
      while (
        i < body.length &&
        body[i]?.text !== ',' &&
        body[i + 1]?.text !== ':' &&
        !(field !== 'n' && i > start && body[i]?.text === 'n')
      )
        i++;
      if (start === i)
        fail(`Missing t.${kind} value for "${field}"`, undefined, fieldToken);
      fields.set(field, body.slice(start, i));
    }
    if (body[i]?.text === ',') i++;
  }
  if (!fields.has('n'))
    fail(
      `t.${kind} needs a numeric "n" field`,
      'Add n: count, or write n if the count is already named n',
      expression[0]
    );
  if (!fields.has('other'))
    fail(
      `t.${kind} needs an "other" branch`,
      'Supply the fallback with other: t.part"${t.COUNT} items"',
      expression[0]
    );

  return { fields, extras: extras.sort() };
}

function formatter(helper: string, expression: Token[], fail: Fail) {
  const args = expression[3]?.body;
  if (
    expression.length !== 4 ||
    expression[3]?.text !== '(' ||
    !args?.length ||
    args[0]?.text === ','
  )
    return fail(`Expected a value for t.${helper}`, undefined, expression[0]);
  const end = args.length - (args.at(-1)?.text === ',' ? 1 : 0);
  const comma = args.findIndex((token) => token.text === ',');
  const supplied = comma >= 0 && comma < end;
  const option = supplied ? args[comma + 1] : expression[0];
  const style = supplied
    ? literal(option, comma + 2 < end ? args[comma + 2] : undefined)
    : '';
  if (style === undefined || (supplied && !style)) {
    if (helper === 'currency')
      return fail(
        't.currency needs a single literal ISO currency code',
        'Use "USD" or format a runtime code with gt.currency and interpolate the result',
        option
      );
    if (helper === 'unit')
      return fail(
        't.unit needs a single literal unit',
        'Use a unit such as "kilometer"',
        option
      );
    return fail(
      `t.${helper} needs a single literal style`,
      `Use "${helper === 'num' ? 'integer' : 'short'}" or omit the style`,
      option
    );
  }

  const number = helper !== 'date' && helper !== 'time';
  let format: string = style;
  if (helper === 'currency') {
    if (!/^[A-Z]{3}$/.test(style))
      fail(
        't.currency needs a literal ISO currency code, such as "USD"',
        undefined,
        option
      );
    format = '::currency/' + style;
  } else if (helper === 'unit') {
    // The GT skeleton parser checks unit spelling but allows unknown unit names.
    try {
      Intl.NumberFormat('en', { style: 'unit', unit: style });
    } catch {
      fail(
        't.unit needs a supported literal unit, such as "kilometer"',
        undefined,
        option
      );
    }
    format = '::unit/' + style;
  } else {
    const allowed = number
      ? ['decimal', 'integer', 'percent', 'compact']
      : ['short', 'medium', 'long', 'full'];
    if (style && !allowed.includes(style))
      fail(
        `Invalid t.${helper} style "${style}"`,
        'Use ' + allowed.join(', '),
        option
      );
    if (style === 'decimal') format = '';
    if (style === 'compact') format = '::compact-short';
  }
  return { kind: number ? 'number' : helper, style, format };
}

// Check that ICU saw exactly the placeholders and branches the interpolator
// will produce. A literal plural branch must not inject a second argument.
function validate(source: string, expected: Map<string, Shape>, fail: Fail) {
  try {
    const { tree } = icuToMessage(source);
    forEachPlaceholder(tree, (node) => {
      const shape = expected.get(node[0]);
      if (!shape || shape.kind !== node[1])
        throw new Error(`Unexpected placeholder "${node[0]}"`);
      expected.delete(node[0]);
      if (node[1] === 'plural' || node[1] === 'selectordinal') {
        if (
          shape.selectors?.length !== Object.keys(node[2]).length ||
          !shape.selectors.every((id) => Object.hasOwn(node[2], id))
        )
          throw new Error('Unbalanced ICU syntax in a plural branch');
      }
    });
    if (expected.size) throw new Error('Missing interpolation in a branch');
  } catch (error) {
    fail(
      'Invalid tagged Blood message or branch',
      error instanceof Error ? error.message : undefined
    );
  }
}

function checkValue(tokens: Token[], fail: Fail) {
  for (const [i, token] of tokens.entries()) {
    if (token.body) checkValue(token.body, fail);
    if (token.parts) {
      // The extractor visits nested t"…" messages separately. Interpolations
      // in ordinary strings still belong to the enclosing expression.
      const prefix = tokens[i - 1];
      const tagged =
        prefix?.text === 't' &&
        prefix.end === token.start &&
        tokens[i - 2]?.text !== '.';
      if (!tagged) {
        for (const part of token.parts) {
          if (typeof part !== 'string') checkValue(part, fail);
        }
      }
    }
    if (tokens[i - 1]?.text === '.' || !startsWith(tokens, i, 't', '.'))
      continue;
    const helper = tokens[i + 2]?.text;
    if (helper === 'COUNT')
      fail(
        't.COUNT belongs directly in a t.part branch',
        'Write t.part"${t.COUNT} files"',
        token
      );
    if (helper && isChoiceCall(helper))
      fail(
        `t.${helper} returns a complete message`,
        'Use a choice record inside a translated sentence',
        token
      );
    if (helper && isTagHelper(helper))
      fail(
        `Write t.${helper} directly in its own interpolation`,
        undefined,
        token
      );
  }
}

/** Infer the catalog tree and runtime lookup key without evaluating user code. */
export function tagged(
  token: Token | Token[],
  fail: Fail,
  derive?: (expr: Token[]) => LiteralText
): Tagged {
  const slots: Slot[] = [];
  const key: Key = [];
  const exact = new Set<string>();
  const helpers = new Set<string>();
  const expected = new Map<string, Shape>();

  function reserve(type: Slot, shape: Shape) {
    const name = 'v' + slots.length;
    slots.push(type);
    expected.set(name, shape);
    return name;
  }

  function choice(kind: string, expression: Token[], key: Key) {
    const { fields, extras } = choiceFields(kind, expression, fail);
    checkValue(fields.get('n')!, fail);
    const ordinal = kind === 'Ordinal' || kind === 'ordinal';
    const fractional = kind === 'Fractional' || kind === 'fractional';
    const type = ordinal ? 'selectordinal' : 'plural';
    const step = ordinal ? 'o' : fractional ? 'f' : 'p';
    key.push(step);
    const selectors: string[] = [];
    // The builder saves the count before any of its nested values.
    const name = reserve(fractional ? 'f64' : 'i64', { kind: type, selectors });
    const branches: string[] = [];
    function branch(field: string) {
      const value = fields.get(field);
      if (!value) {
        key.push('');
        return;
      }
      let text: string;
      if (startsWith(value, 0, 't', '.', 'part')) {
        if (
          value.length !== 4 ||
          value[3]?.text !== '"' ||
          value[2]!.end !== value[3]!.start
        )
          return fail(
            `The "${field}" branch of t.${kind} needs t.part"..."`,
            'Put the whole branch inside t.part"…" with no space after part',
            value[0]
          );
        const nested: Key = [];
        key.push(nested);
        text = template(value[3]!, nested, true);
      } else {
        const raw = literal(value[0], value[1]);
        if (raw === undefined)
          return fail(
            `The "${field}" branch of t.${kind} needs a literal string or t.part"…"`,
            value[0]?.parts && value.length === 1
              ? 'Prefix this interpolated string with t.part so its values can be translated in context'
              : 'Keep the wording in the source and insert values with t.part"${t.COUNT} items for $name"',
            value[0]
          );
        if (!raw && field !== 'other')
          fail(
            `The "${field}" branch of t.${kind} cannot be empty`,
            'Use t.part"" for an intentionally empty branch or omit the field',
            value[0]
          );
        key.push(raw);
        text = escapeText(raw, true);
      }
      const id = selector(field);
      selectors.push(id);
      branches.push(`${id} {${text}}`);
    }
    for (const field of extras) {
      exact.add(field);
      key.push(field);
      branch(field);
    }
    key.push('@');
    for (const field of categories) branch(field);
    return `{${name}, ${type}, ${branches.join(' ')}}`;
  }

  function template(quote: Token, key: Key, inBranch = false): string {
    if (!quote.parts?.length)
      return fail('Expected an interpolated Blood string');
    let source = '';
    let text = '';
    for (const part of quote.parts) {
      if (typeof part === 'string') {
        text += part;
        key.push(part);
        continue;
      }
      if (!part.length) fail('Expected an expression in a Blood interpolation');
      const helper = startsWith(part, 0, 't', '.') ? part[2]?.text : undefined;
      if (startsWith(part, 0, 'gt', '.', 'derive')) {
        fail(
          'Use t.derive inside a tagged string so its alternatives can be translated'
        );
      }
      if (helper?.endsWith('Parts') && choiceKind.test(helper.slice(0, -5))) {
        fail(
          `Use t.${helper.slice(0, -5)} instead of t.${helper}`,
          'Use plain strings and t.part"…" together in the same choice',
          part[0]
        );
      }
      if (helper === 'derive' && derive) {
        helpers.add(helper);
        const value = derive(part);
        key.push('d', value);
        text += value;
        continue;
      }
      source += escapeText(text, inBranch);
      text = '';
      if (helper === 'COUNT') {
        if (!inBranch || part.length !== 3)
          fail(
            't.COUNT belongs directly in a t.part branch',
            'Write t.part"${t.COUNT} files"',
            part[0]
          );
        helpers.add(helper);
        key.push('count');
        source += '#';
      } else if (helper && isChoiceCall(helper)) {
        const record = helper[0]!.toUpperCase() + helper.slice(1);
        fail(
          `t.${helper} returns a complete message`,
          `Use t.${record} { n: count, one: "One", other: "Many" } inside a sentence`,
          part[0]
        );
      } else if (helper && choiceKind.test(helper)) {
        helpers.add(helper);
        source += choice(helper, part, key);
      } else if (helper && formatters.includes(helper)) {
        helpers.add(helper);
        const { kind, style, format } = formatter(helper, part, fail);
        checkValue(part[3]!.body!, fail);
        const name = reserve(kind === 'number' ? 'f64' : 'i64', { kind });
        key.push(helper, style);
        source += `{${name}, ${kind}${format ? ', ' + format : ''}}`;
      } else if (helper === 'part') {
        fail(
          'Use t.part"..." inside a t.Plural, t.Ordinal or t.Fractional branch',
          undefined,
          part[0]
        );
      } else {
        checkValue(part, fail);
        source += '{' + reserve('str', {}) + '}';
        key.push('v');
      }
    }
    return source + escapeText(text, inBranch);
  }
  let source: string;
  if (Array.isArray(token)) {
    const kind = token[2]!.text;
    helpers.add(kind);
    // A complete choice shares the same catalog and renderer as the
    // corresponding single-hole tag, including the two empty literals.
    key.push('');
    source = choice(kind, token, key);
    key.push('');
  } else source = template(token, key);
  if (slots.length) validate(source, expected, fail);
  return {
    source,
    key,
    slots,
    ...(exact.size && { exact: [...exact].sort() }),
    ...(helpers.size && { helpers: [...helpers].sort() }),
  };
}

// Derived choices are source text. Emit one translation per combination.
// Values in ordinary holes remain opaque.
export function taggedVariants(
  token: Token | Token[],
  source: string,
  fail: Fail
): Tagged[] {
  let variants: LiteralText[][] = [[]];
  const first = tagged(token, fail, (expr) => {
    const choices = messageVariants(expr, source, fail);
    checkValue(expr[3]!.body!, fail);
    if (variants.length * choices.length > MAX_MESSAGE_VARIANTS)
      fail(
        `A Blood message has more than ${MAX_MESSAGE_VARIANTS} possible texts`,
        'Split it into smaller messages'
      );
    variants = variants.flatMap((prefix) =>
      choices.map((value) => [...prefix, value])
    );
    return choices[0]!;
  });
  return [
    first,
    ...variants.slice(1).map((values) => {
      let i = 0;
      return tagged(token, fail, () => values[i++]!);
    }),
  ];
}
