import { MAX_MESSAGE_VARIANTS } from 'generaltranslation/internal';
import { messageVariants } from './derive.js';
import { icuToMessage } from '@generaltranslation/icu/convert';
import { forEachPlaceholder } from '@generaltranslation/icu/internal';
import { literal, startsWith, type Token } from './tokens.js';

type Fail = (message: string, fix?: string) => never;
type Slot = 'str' | 'i64' | 'f64';
type Shape = { kind?: string; selectors?: string[] };
export type Tagged = {
  source: string;
  key: string[];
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

function escapeText(text: string) {
  // Consecutive pieces of quoted ICU syntax must share one pair of quotes.
  return text.replace(/'|[{}<][{}<']*/g, (run) =>
    run === "'" ? "''" : "'" + run.replaceAll("'", "''") + "'"
  );
}

const choiceKind = /^(?:Plural|Ordinal|Fractional)(?:Parts)?$/;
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

function choiceFields(kind: string, expression: Token[], fail: Fail) {
  const body = expression[3]?.body;
  if (expression.length !== 4 || expression[3]?.text !== '{' || !body)
    return fail(`Expected t.${kind} { n: count, other: "# items" }`);

  const fields = new Map<string, Token[]>();
  const extras: string[] = [];
  for (let i = 0; i < body.length;) {
    const field = body[i++]!.text;
    if (field !== 'n' && !categories.includes(field)) {
      if (!field.startsWith('eq_')) fail(`Unknown t.${kind} field "${field}"`);
      if (
        !/^eq_(?:neg_)?[1-9]\d*$/.test(field) ||
        !Number.isSafeInteger(Number(selector(field).slice(1)))
      )
        fail(
          `Invalid exact plural selector "${field}"`,
          'Use eq_0, eq_1 or eq_neg_1 with a safe decimal integer'
        );
      extras.push(field);
    }
    if (fields.has(field)) fail(`Duplicate t.${kind} field "${field}"`);
    if (field === 'n' && body[i]?.text !== ':') {
      fields.set(field, []);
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
      fields.set(field, body.slice(start, i));
    }
    if (body[i]?.text === ',') i++;
  }
  if (!fields.has('n')) fail(`t.${kind} needs a numeric "n" field`);
  if (!fields.has('other')) fail(`t.${kind} needs an "other" branch`);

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
    return fail(`Expected a value for t.${helper}`);
  const end = args.length - (args.at(-1)?.text === ',' ? 1 : 0);
  const comma = args.findIndex((token) => token.text === ',');
  const supplied = comma >= 0 && comma < end;
  const style = supplied ? literal(args[comma + 1]) : '';
  if (style === undefined || (supplied && (comma + 2 !== end || !style)))
    return fail(`t.${helper} needs a single literal style`);

  const number = helper !== 'date' && helper !== 'time';
  let format = style;
  if (helper === 'currency') {
    if (!/^[A-Z]{3}$/.test(style))
      fail('t.currency needs a literal ISO currency code, such as "USD"');
    format = '::currency/' + style;
  } else if (helper === 'unit') {
    // The GT skeleton parser checks unit spelling but allows unknown unit names.
    try {
      Intl.NumberFormat('en', { style: 'unit', unit: style });
    } catch {
      fail('t.unit needs a supported literal unit, such as "kilometer"');
    }
    format = '::unit/' + style;
  } else {
    const allowed = number
      ? ['decimal', 'integer', 'percent', 'compact']
      : ['short', 'medium', 'long', 'full'];
    if (style && !allowed.includes(style))
      fail(`Invalid t.${helper} style "${style}"`, 'Use ' + allowed.join(', '));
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
    if (tokens[i - 1]?.text === '.' || !startsWith(tokens, i, 't', '.'))
      continue;
    const helper = tokens[i + 2]?.text;
    if (helper && isTagHelper(helper))
      fail(`Write t.${helper} directly in its own interpolation`);
  }
}

/** Infer the catalog tree and runtime lookup key without evaluating user code. */
export function tagged(
  token: Token,
  fail: Fail,
  derive?: (expr: Token[]) => string
): Tagged {
  const slots: Slot[] = [];
  const key: string[] = [];
  const exact = new Set<string>();
  const helpers = new Set<string>();
  const expected = new Map<string, Shape>();

  function reserve(type: Slot, shape: Shape) {
    const name = 'v' + slots.length;
    slots.push(type);
    expected.set(name, shape);
    return name;
  }

  function choice(kind: string, expression: Token[]) {
    const { fields, extras } = choiceFields(kind, expression, fail);
    checkValue(fields.get('n')!, fail);
    const parts = kind.endsWith('Parts');
    const ordinal = kind.startsWith('Ordinal');
    const fractional = kind.startsWith('Fractional');
    const type = ordinal ? 'selectordinal' : 'plural';
    const step = ordinal ? 'o' : fractional ? 'f' : 'p';
    key.push(parts ? step.toUpperCase() : step);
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
      if (parts) {
        if (
          value.length !== 4 ||
          !startsWith(value, 0, 't', '.', 'part', '"') ||
          value[2]!.end !== value[3]!.start
        )
          return fail(`The "${field}" branch of t.${kind} needs t.part"..."`);
        key.push('+');
        text = template(value[3]!);
        key.push('-');
      } else {
        const raw = value.length === 1 ? literal(value[0]) : undefined;
        if (raw === undefined)
          return fail(
            `The "${field}" branch of t.${kind} needs a literal string`,
            `Use t.${kind}Parts with t.part"..." for branch values`
          );
        if (!raw && field !== 'other')
          fail(`The "${field}" branch of t.${kind} cannot be empty`);
        key.push(raw);
        text = raw;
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

  function template(quote: Token): string {
    if (!quote.parts?.length)
      return fail('Expected an interpolated Blood string');
    let source = '';
    for (const part of quote.parts) {
      if (typeof part === 'string') {
        source += escapeText(part);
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
      if (helper === 'derive' && derive) {
        helpers.add(helper);
        const value = derive(part);
        key.push('d', value);
        source += escapeText(value);
      } else if (helper && choiceKind.test(helper)) {
        helpers.add(helper);
        source += choice(helper, part);
      } else if (helper && formatters.includes(helper)) {
        helpers.add(helper);
        const { kind, style, format } = formatter(helper, part, fail);
        checkValue(part[3]!.body!, fail);
        const name = reserve(kind === 'number' ? 'f64' : 'i64', { kind });
        key.push(helper, style);
        source += `{${name}, ${kind}${format ? ', ' + format : ''}}`;
      } else if (helper === 'part') {
        fail(
          'Use t.part"..." inside a t.PluralParts, t.OrdinalParts or t.FractionalParts branch'
        );
      } else {
        checkValue(part, fail);
        source += '{' + reserve('str', {}) + '}';
        key.push('v');
      }
    }
    return source;
  }
  const source = template(token);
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
  token: Token,
  source: string,
  fail: Fail
): Tagged[] {
  let variants: string[][] = [[]];
  const first = tagged(token, fail, (expr) => {
    const choices = messageVariants(expr, source, fail);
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
