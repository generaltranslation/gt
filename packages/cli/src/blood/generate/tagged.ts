import type { Tagged } from '../parse/tagged.js';
import { literal } from './render.js';

import { fragments } from './parts.js';
import { categories as branches } from '../parse/tagged.js';

// The extractor and the native interpolator visit branches in the same
// canonical order, regardless of the order of fields in a Blood struct.
function choice(name: string, exact: string[], mixed: boolean) {
  const fractional = name === 'Fractional';
  const keys = [...exact, ...branches];
  // Infer each branch independently. Omitted fields default to str, so
  // they don't allocate fragment builders.
  const params = keys.map((_, i) => 'B' + i);
  const declaration = mixed
    ? '<' + params.map((p) => p + ': Branch + Discard = str').join(', ') + '>'
    : '';
  const constraints = mixed
    ? '<' + params.map((p) => p + ': Branch').join(', ') + '>'
    : '';
  const record = mixed ? name + '<' + params.join(', ') + '>' : name;
  const fields = keys.map((key, i) => {
    const type = mixed ? params[i] : 'str';
    const empty = mixed ? 'gt_absent<' + type + '>()' : '""';
    return key + ': ' + type + (key === 'other' ? '' : ' = ' + empty);
  });
  function step(key: string, optional: boolean) {
    const field = 'value.' + key;
    const emit = mixed ? `Branch.write(${field}, mut b)` : `b.step(${field})`;
    if (!optional) return emit;
    const present = mixed ? `Branch.present(${field})` : `!${field}.is_empty()`;
    return `if ${present} { b.step("${key}"); ${emit} }`;
  }
  const steps = [
    ...exact.map((key) => step(key, true)),
    'b.step("@")',
    ...branches.map((key) => step(key, false)),
  ];
  return `pub struct ${name}${declaration} {
    n: ${fractional ? 'f64' : 'i64'}
    ${fields.join('\n    ')}
}
impl${constraints} Part for ${record} {
    fn append(value: ${record}, mut b: Builder) {
        b.step("${name[0]!.toLowerCase()}")
        b.save(Slot { ${fractional ? 'decimal' : 'quantity'}: value.n })
        ${steps.join('\n        ')}
    }
}`;
}

function formatter(name: string) {
  const numeric = name === 'num' || name === 'currency' || name === 'unit';
  const type = numeric ? 'f64' : 'i64';
  const marker = 'Format_' + name;
  const option =
    name === 'currency' ? 'code' : name === 'unit' ? 'unit' : 'style';
  return `pub struct ${marker} { value: ${type}, style: str }
pub fn ${name}(value: ${type}, ${option}: str${option !== 'style' ? '' : ' = ""'}) -> ${marker} {
    ${marker} { value, style: ${option}.clone() }
}
impl Part for ${marker} {
    fn append(value: ${marker}, mut b: Builder) {
        b.step("${name}")
        b.step(value.style)
        b.save(Slot { ${numeric ? 'decimal' : 'quantity'}: value.value })
    }
}`;
}

const derived = `pub struct Derived { value: str }
pub fn derive(value: str) -> Derived { Derived { value: value.clone() } }
impl Part for Derived {
    fn append(value: Derived, mut b: Builder) {
        b.step("d")
        b.step(value.value)
    }
}`;

function primitive(type: string) {
  return `impl Part for ${type} {
    fn append(value: ${type}, mut b: Builder) {
        b.step("v")
        b.save(Slot { text: ${type === 'str' ? 'value.clone()' : '"$value"'} })
    }
}`;
}

const begin = (init = 'Builder {}') => `@interpolator
pub fn begin(holes: u64, static_bytes: u64) -> Builder {
    ${init}
}`;

// Literal labels bypass the interpolation trie, even in mixed catalogs.
function labels(entries: Map<string, string>) {
  const arms = [...entries].map(
    ([text, name]) => `        ${literal(text)} => ${name}(m),`
  );
  return `priv fn gt_label(m: Catalog, value: str) -> str {
    match value {
${arms.join('\n')}
        _ => value.clone()
    }
}`;
}

// A label-only catalog needs no slots or transition table.
function plain() {
  return `pub struct Builder { text: str = "" }

${begin()}

pub fn Builder.lit(mut b: Builder, value: str) { b.text = value.clone() }

pub fn Builder.finish(move b: Builder) -> str needs { Intl } {
    let result = ""
    Locale.with(gt_current()) { m => result = gt_label(m, b.text) }
    move result
}`;
}

export function taggedRuntime(tags: Map<Tagged, string>) {
  const literalTags = new Map<string, string>();
  const helpers = new Set<string>();
  const exact = new Set<string>();
  // The interpolator receives literals and values in order. Compile those
  // events into a trie. Application data never participates in lookup.
  const transitions: Map<string | number, number>[] = [new Map()];
  const results = new Map<number, string>();
  let nested = false;
  function insert(key: Tagged['key']): number {
    let state = 0;
    for (const token of key) {
      // A nested fragment compiles to one numeric edge. It can never
      // collide with a literal and requires no token buffer at runtime.
      const step = typeof token === 'string' ? token : insert(token);
      if (typeof step === 'number') nested = true;
      const edges = transitions[state]!;
      let next = edges.get(step);
      if (next === undefined) {
        next = transitions.length;
        edges.set(step, next);
        transitions.push(new Map());
      }
      state = next;
    }
    return state;
  }
  let formatted = false;
  for (const [{ key, slots, helpers: used, exact: extra }, name] of tags) {
    if (key.length === 1 && typeof key[0] === 'string') {
      literalTags.set(key[0], name);
      continue;
    }
    for (const kind of used ?? []) helpers.add(kind);
    for (const field of extra ?? []) exact.add(field);
    const state = insert(key);
    const args = slots.map((kind, i) => {
      if (kind !== 'str') formatted = true;
      const slot = i === 0 ? 'b.first' : 'b.rest[' + (i - 1) + ']';
      return (
        'v' +
        i +
        ': ' +
        slot +
        '.' +
        (kind === 'str'
          ? 'text.clone()'
          : kind === 'i64'
            ? 'quantity'
            : 'decimal')
      );
    });
    const call =
      name + '(m' + (args.length ? ', ' + args.join(', ') : '') + ')';
    if (results.has(state) && results.get(state) !== call)
      throw new Error('Ambiguous Blood string tag');
    results.set(state, call);
  }
  const direct = labels(literalTags);
  if (!results.size) return direct + '\n\n' + plain();
  const labelState = transitions.length + 1;
  function advance(fragment: boolean) {
    const states = transitions.flatMap((edges, i) => {
      const arms = [...edges].flatMap(([value, next]) => {
        if (fragment !== (typeof value === 'number')) return [];
        const pattern = typeof value === 'string' ? literal(value) : value;
        return [`${pattern} => ${next},`];
      });
      if (!arms.length) return [];
      return [
        `        ${i} => match value { ${arms.join(' ')} _ => ${transitions.length} },`,
      ];
    });
    return `priv fn Builder.${fragment ? 'fragment' : 'step'}(mut b: Builder, value: ${fragment ? 'u64' : 'str'}) {
    b.state = match b.state {
${states.join('\n')}
        _ => ${transitions.length}
    }
}`;
  }
  const definitions = [...helpers]
    .sort()
    .map((kind) =>
      kind === 'derive'
        ? derived
        : /^[A-Z]/.test(kind)
          ? choice(kind, [...exact].sort(), nested)
          : formatter(kind)
    );
  return `${direct}

priv fn gt_render_tag(m: Catalog, b: Builder) -> str${formatted ? ' needs { gt.Intl }' : ''} {
    match b.state {
        ${labelState} => gt_label(m, b.first.text),
${[...results].map(([state, call]) => '        ' + state + ' => ' + call + ',').join('\n')}
        _ => "[Uncompiled message. Run gt blood.]"
    }
}

pub struct Slot { text: str = "", quantity: i64 = 0, decimal: f64 = 0.0 }
pub struct Builder {
    state: u64 = 0
    empty: bool = true
    first: Slot = Slot {}
    rest: Vec<Slot> = []
}
pub trait Part { fn append(value: Self, mut b: Builder) }

${begin(`Builder { state: if holes == 0 { ${labelState} } else { 0 } }`)}

${advance(false)}${nested ? '\n\n' + advance(true) : ''}

priv fn Builder.save(mut b: Builder, move slot: Slot) {
    if b.empty {
        b.first = move slot
        b.empty = false
    } else { b.rest.push(move slot) }
}

pub fn Builder.lit(mut b: Builder, value: str) {
    if b.state == ${labelState} { b.first.text = value.clone() }
    else { b.step(value) }
}

pub fn Builder.val<T: Part>(mut b: Builder, value: T) {
    Part.append(value, mut b)
}

pub fn Builder.finish(move b: Builder) -> str needs { Intl } {
    let result = ""
    Locale.with(gt_current()) { m => result = gt_render_tag(m, b) }
    move result
}

${['str', 'bool', 'i8', 'i16', 'i32', 'i64', 'u8', 'u16', 'u32', 'u64', 'f32', 'f64'].map(primitive).join('\n')}

${nested ? fragments() + '\n\n' : ''}${definitions.join('\n\n')}`;
}
