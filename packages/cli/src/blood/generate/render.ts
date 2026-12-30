import type {
  MessageFormats,
  MessageTree,
  DateTimeFormattingContext,
} from '@generaltranslation/icu';
import { messageToIcu } from '@generaltranslation/icu/convert';
import { DEFAULT_DATE_TIME_STYLE } from '@generaltranslation/icu/internal';

// Catalog text is untrusted and Blood interpolates even a bare $name.
export function literal(text: string): string {
  return (
    '"' +
    Array.from(text)
      .map((c) => {
        if (c === '$') return '$$';
        if (c === '"' || c === '\\') return '\\' + c;
        const point = c.codePointAt(0)!;
        if (point >= 0xd800 && point <= 0xdfff)
          throw new Error('Invalid Unicode surrogate');
        return point < 32 ||
          point === 127 ||
          point === 0x2028 ||
          point === 0x2029
          ? `\\u{${point.toString(16)}}`
          : c;
      })
      .join('') +
    '"'
  );
}

const reserved = new Set(
  'as break const continue defer else enum errdefer fail fails false fn for from if impl in is layer let linear loop match move mut namespace needs priv provide pub region recur requires return self service struct test trait true try type use view while'.split(
    ' '
  )
);

export function identifier(name: string): string {
  if (
    !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name) ||
    name === '_' ||
    reserved.has(name)
  ) {
    throw new Error(`Choose a Blood identifier for "${name}"`);
  }
  return name;
}

export type Fields = Map<string, 'str' | 'i64' | 'f64'>;

export function fieldsFor(tree: MessageTree): Fields {
  const fields: Fields = new Map();
  function visit(nodes: MessageTree) {
    if (typeof nodes === 'string') return;
    for (const node of nodes) {
      if (typeof node === 'string' || node === 0) continue;
      const [name, kind, style] = node;
      if (kind === 'tag') {
        visit(style);
        continue;
      }
      const type =
        kind === 'number'
          ? 'f64'
          : kind === 'select' || kind === undefined
            ? 'str'
            : 'i64';
      const previous = fields.get(name);
      if (
        previous &&
        previous !== type &&
        (previous === 'str' || type === 'str')
      ) {
        throw new Error(
          `"${name}" needs both text and a numeric value. Give each a different name`
        );
      }
      fields.set(identifier(name), previous === 'i64' ? previous : type);
      if (kind === 'plural' || kind === 'selectordinal' || kind === 'select') {
        Object.values(style).forEach(visit);
      }
    }
  }
  visit(tree);
  return fields;
}

function int(value: string | number) {
  const n = Number(value);
  if (!Number.isSafeInteger(n))
    throw new Error(`Expected an exact integer for "${value}"`);
  return `${n}i64`;
}

// Reuse GT's converter so scale, units, rounding and hour cycles round-trip
// from the source. A translation never supplies formatting instructions.
function skeleton(tree: MessageTree, formats: MessageFormats): string {
  const converted = messageToIcu({ tree, formats });
  const start = converted.icu.indexOf('::');
  if (start < 0 || Object.keys(converted.formats).length) {
    throw new Error(`Unsupported formatting in ${converted.icu}`);
  }
  return portable(converted.icu.slice(start, -1));
}

const UNITS = {
  angle: 'degree',
  area: 'acre hectare',
  concentr: 'percent',
  digital:
    'bit byte gigabit gigabyte kilobit kilobyte megabit megabyte petabyte terabit terabyte',
  duration:
    'day hour microsecond millisecond minute month nanosecond second week year',
  length:
    'centimeter foot inch kilometer meter mile mile-scandinavian millimeter yard',
  mass: 'gram kilogram ounce pound stone',
  temperature: 'celsius fahrenheit',
  volume: 'fluid-ounce gallon liter milliliter',
};
const TYPED_UNITS = new Map(
  Object.entries(UNITS).flatMap(([type, units]) =>
    units.split(' ').map((unit) => [unit, `${type}-${unit}`] as const)
  )
);

// Windows 10 and Android 10 and 11 ship an ICU that predates `unit/`, `%x100`
// and `integer-width/*`. Newer versions still read these older spellings.
function portable(skeleton: string) {
  return skeleton
    .replace('%x100', 'percent scale/100')
    .replace('integer-width/*', 'integer-width/+')
    .replace(/(?<=::| )unit\/(\S+)/, (token, unit: string) => {
      const [value, per] = unit
        .split('-per-')
        .map((part) => TYPED_UNITS.get(part));
      if (!value || (unit.includes('-per-') && !per)) return token;
      return `measure-unit/${value}${per ? ` per-measure-unit/${per}` : ''}`;
    });
}

// Emit one Blood literal for a simple interpolation. Only the source's own
// argument names may become Blood expressions.
export function interpolation(
  tree: MessageTree,
  leaf?: (text: string, borrow: boolean) => string
): string | undefined {
  if (typeof tree === 'string') return literal(tree);
  let text = '"';
  for (const node of tree) {
    if (typeof node === 'string')
      text += leaf ? '${' + leaf(node, true) + '}' : literal(node).slice(1, -1);
    else if (node !== 0 && node[1] === undefined)
      text += '${values.' + identifier(node[0]) + '}';
    else return undefined;
  }
  return text + '"';
}

// Precompute the tag path for every run when the whole message is static.
export function staticRich(
  tree: MessageTree,
  leaf: (text: string) => string = literal
): string | undefined {
  const runs: string[] = [];
  const tags: string[] = [];
  const counts = new Map<string, number>();
  function visit(nodes: MessageTree): boolean {
    for (const node of typeof nodes === 'string' ? [nodes] : nodes) {
      if (typeof node === 'string') {
        if (node) {
          const path = tags.length ? 'tag/' + tags.join('/') : 'text';
          const index = counts.get(path) ?? 0;
          const key = literal(path + ':' + index);
          counts.set(path, index + 1);
          runs.push(
            `gt.Run { key: ${key}, text: ${leaf(node)}, tags: [${tags.map(literal).join(', ')}] }`
          );
        }
      } else if (node !== 0 && node[1] === 'tag') {
        tags.push(node[0]);
        if (!visit(node[2])) return false;
        tags.pop();
      } else return false;
    }
    return true;
  }
  return visit(tree) ? `gt.from_runs([${runs.join(', ')}])` : undefined;
}

export function renderBody(
  tree: MessageTree,
  fields: Fields,
  formats: MessageFormats,
  rich: boolean,
  language: string,
  options: {
    leaf?: (text: string) => string;
  } = {}
): string {
  const leaf = options.leaf ?? literal;
  const lines: string[] = [];
  let depth = 0;
  const emit = (s: string) => lines.push('    '.repeat(depth) + s);
  const push = (s: string) => emit(`out.push(${s})`);
  function render(nodes: MessageTree, count?: string, decimalCount = false) {
    if (typeof nodes === 'string') {
      push(leaf(nodes));
      return;
    }
    for (const node of nodes) {
      if (typeof node === 'string') {
        push(leaf(node));
        continue;
      }
      if (node === 0) {
        if (!count) throw new Error('Missing enclosing plural for #');
        push(
          decimalCount
            ? `gt.number(${language}, ${count}, "decimal", "")`
            : `gt.integer(${language}, ${count})`
        );
        continue;
      }
      const [name, kind, style] = node;
      const value = kind === 'tag' ? '' : 'values.' + identifier(name);
      const context = Object.hasOwn(formats, name) ? formats[name]! : {};
      switch (kind) {
        case undefined:
          push(value);
          break;
        case 'number': {
          if (style === 'currency' && !('currency' in context))
            throw new Error(
              'Specify an ISO currency code, for example ::currency/USD'
            );
          const integer = fields.get(name) === 'i64';
          const contextKeys = Object.keys(context);
          // A count can appear as both {n, number} and #. Keep both exact
          // above 2^53. ICU's integer style sets only maximumFractionDigits.
          if (
            integer &&
            style === undefined &&
            contextKeys.every((key) => key === 'maximumFractionDigits')
          ) {
            push(`gt.integer(${language}, ${value})`);
            break;
          }
          // ICU skeletons default to half-even and six decimal places.
          // Match Intl for decimals, units and percentages. Currencies and
          // compact notation have their own precision rules.
          const defaults =
            style !== 'currency' &&
            !('notation' in context && context.notation === 'compact') &&
            !contextKeys.some((key) =>
              /(?:Fraction|Significant)Digits$|^roundingIncrement$/.test(key)
            )
              ? { maximumFractionDigits: style === 'percent' ? 0 : 3 }
              : {};
          const options = {
            roundingMode: 'halfExpand' as const,
            ...defaults,
            ...context,
          };
          const format =
            typeof style !== 'object' && !contextKeys.length
              ? (style ?? 'decimal')
              : skeleton([node], { [name]: options });
          push(
            integer
              ? `gt.integer(${language}, ${value}, ${literal(format)})`
              : `gt.number(${language}, ${value}, ${literal(format)}, "")`
          );
          break;
        }
        case 'date':
        case 'time': {
          const { timeZone, ...other }: DateTimeFormattingContext = context;
          const dateStyle =
            typeof style === 'object' || Object.keys(other).length
              ? skeleton([node], { [name]: other })
              : (style ?? DEFAULT_DATE_TIME_STYLE);
          push(
            `gt.datetime(${language}, ${value}, ${literal(kind)}, ${literal(dateStyle)}, ${literal(timeZone ?? '')})`
          );
          break;
        }
        case 'tag':
          if (!rich) throw new Error('Expected a rich message for a tag');
          emit(`out.open(${literal(name)})`);
          render(style, count, decimalCount);
          emit(`out.close(${literal(name)})`);
          break;
        case 'select':
        case 'plural':
        case 'selectordinal': {
          const plural = kind !== 'select';
          const fractional = plural && fields.get(name) === 'f64';
          const numeric = (n: string | number) =>
            fractional ? int(n).replace('i64', '.0') : int(n);
          const offset = node[3] ?? 0;
          const adjusted = !plural
            ? count
            : offset
              ? fractional
                ? `(${value} - ${numeric(offset)})`
                : `${value}.saturating_sub(${numeric(offset)})`
              : value;
          const entries = Object.entries(style);
          const exact = entries.filter(
            ([key]) => plural && key.startsWith('=')
          );
          for (const [key, branch] of exact) {
            emit(`if ${value} == ${numeric(key.slice(1))} {`);
            depth++;
            render(branch, adjusted, plural ? fractional : decimalCount);
            depth--;
            emit('} else {');
            depth++;
          }
          const selector = fractional
            ? `gt.plural_fractional(${language}, ${adjusted})`
            : plural
              ? `gt.plural(${language}, ${adjusted}, ${kind === 'selectordinal'})`
              : value;
          emit(`match ${selector} {`);
          depth++;
          for (const [key, branch] of entries) {
            if (key === 'other' || (plural && key.startsWith('='))) continue;
            emit(`${literal(key)} => {`);
            depth++;
            render(branch, adjusted, plural ? fractional : decimalCount);
            depth--;
            emit('},');
          }
          emit('_ => {');
          depth++;
          render(style.other!, adjusted, plural ? fractional : decimalCount);
          depth--;
          emit('}');
          depth--;
          emit('}');
          for (let i = 0; i < exact.length; i++) {
            depth--;
            emit('}');
          }
          break;
        }
      }
    }
  }
  render(tree);
  return lines.join('\n');
}
