import type { BloodMessage } from '../parse/readBloodMessages.js';
import { literal } from './render.js';

import { fragments } from './parts.js';
import { categories as branches } from '../parse/tagged.js';

// The extractor and the native interpolator visit branches in the same
// canonical order, regardless of the order of fields in a Blood struct.
function choice(name: string, exact: string[]) {
  const parts = name.endsWith('Parts');
  const fractional = name.startsWith('Fractional');
  const id = parts ? name[0]! : name[0]!.toLowerCase();
  const fields = [...exact, ...branches].map(
    (key) =>
      key +
      ': ' +
      (parts ? 'Fragment' : 'str') +
      (key === 'other' ? '' : parts ? ' = Fragment {}' : ' = ""')
  );
  function step(key: string, optional: boolean) {
    const field = 'value.' + key;
    const present = parts ? field + '.present' : '!' + field + '.is_empty()';
    const emit = parts
      ? 'b.step("+"); ' + field + '.replay(mut b); b.step("-")'
      : 'b.step(' + field + ')';
    if (optional) return `if ${present} { b.step("${key}"); ${emit} }`;
    return parts ? `if ${present} { ${emit} } else { b.step("") }` : emit;
  }
  const steps = [
    ...exact.map((key) => step(key, true)),
    'b.step("@")',
    ...branches.map((key) => step(key, false)),
  ];
  return `pub struct ${name} {
    n: ${fractional ? 'f64' : 'i64'}
    ${fields.join('\n    ')}
}
impl Part for ${name} {
    fn append(value: ${name}, mut b: Builder) {
        b.step("${id}")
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

const scope = `namespace t

pub service Locale {
    fn with(f: messages.Translator -> ())
}

pub layer For(locale: str): Locale {
    let m: messages.Translator = messages.bind(locale)
    fn with(f: messages.Translator -> ()) { f(m) }
}

pub layer Loaded(m: view messages.Translator): Locale {
    fn with(f: messages.Translator -> ()) { f(m) }
}

pub bundle Intl = { Locale, gt.Intl }

pub fn language() -> str needs { Locale } {
    let code = ""
    Locale.with { m => code = m.language() }
    move code
}

pub fn is_rtl() -> bool needs { Locale } {
    let rtl = false
    Locale.with { m => rtl = m.is_rtl() }
    rtl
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
}

@interpolator
pub fn t.text.begin(holes: u64, static_bytes: u64) -> Builder {
    begin(holes, static_bytes)
}`;

// Literal labels bypass the interpolation trie, even in mixed catalogs.
function labels(entries: Map<string, string>) {
  const arms = [...entries].map(
    ([text, name]) => `        ${literal(text)} => ${name}(m),`
  );
  return `pub fn gt_label(m: Translator, value: str) -> str {
    match value {
${arms.join('\n')}
        _ => value.clone()
    }
}`;
}

// A label-only catalog needs no slots or transition table.
function plain(providers: string) {
  return `${providers}

pub struct Builder { text: str = "" }

${begin()}

pub fn Builder.lit(mut b: Builder, value: str) { b.text = value.clone() }

pub fn Builder.finish(move b: Builder) -> str needs { Locale } {
    let result = ""
    Locale.with { m => result = messages.gt_label(m, b.text) }
    move result
}`;
}

export function taggedRuntime(
  tags: Map<NonNullable<BloodMessage['tag']>, string>,
  scoped: string[]
) {
  const providers = [scope, ...scoped].join('\n\n');
  if (!tags.size) return scoped.length ? providers : '';
  const literalTags = new Map<string, string>();
  const helpers = new Set<string>();
  const exact = new Set<string>();
  // The interpolator receives literals and values in order. Compile those
  // events into a trie. Application data never participates in lookup.
  const transitions: Map<string, number>[] = [new Map()];
  const results = new Map<number, string>();
  let formatted = false;
  for (const [{ key, slots, helpers: used, exact: extra }, name] of tags) {
    if (key.length === 1) {
      literalTags.set(key[0]!, name);
      continue;
    }
    for (const kind of used ?? []) helpers.add(kind);
    for (const field of extra ?? []) exact.add(field);
    let state = 0;
    for (const step of key) {
      const edges = transitions[state]!;
      let next = edges.get(step);
      if (next === undefined) {
        next = transitions.length;
        edges.set(step, next);
        transitions.push(new Map());
      }
      state = next;
    }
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
  if (!results.size) return direct + '\n\n' + plain(providers);
  const labelState = transitions.length + 1;
  const states = transitions.flatMap((edges, i) => {
    if (!edges.size) return [];
    const arms = [...edges].map(
      ([value, next]) => literal(value) + ' => ' + next + ','
    );
    return [
      '        ' +
        i +
        ' => match value { ' +
        arms.join(' ') +
        ' _ => ' +
        transitions.length +
        ' },',
    ];
  });
  const nested = [...helpers].some((kind) => kind.endsWith('Parts'));
  const definitions = [...helpers]
    .sort()
    .map((kind) =>
      kind === 'derive'
        ? derived
        : /^[A-Z]/.test(kind)
          ? choice(kind, [...exact].sort())
          : formatter(kind)
    );
  return `${direct}

pub fn gt_render_tag(m: Translator, b: t.Builder) -> str${formatted ? ' needs { gt.Intl }' : ''} {
    match b.state {
        ${labelState} => gt_label(m, b.first.text),
${[...results].map(([state, call]) => '        ' + state + ' => ' + call + ',').join('\n')}
        _ => "[Uncompiled message. Run gt blood.]"
    }
}

${providers}

pub struct Slot { text: str = "", quantity: i64 = 0, decimal: f64 = 0.0 }
pub struct Builder {
    state: u64 = 0
    empty: bool = true
    first: Slot = Slot {}
    rest: Vec<Slot> = []${nested ? '\n    capture: bool = false\n    tokens: Vec<str> = []' : ''}
}
pub trait Part { fn append(value: Self, mut b: Builder) }

${begin(`Builder { state: if holes == 0 { ${labelState} } else { 0 } }`)}

priv fn Builder.step(mut b: Builder, value: str) {
    ${nested ? 'if b.capture { b.tokens.push(value.clone()); return }\n    ' : ''}b.state = match b.state {
${states.join('\n')}
        _ => ${transitions.length}
    }
}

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

pub fn Builder.finish(move b: Builder) -> str needs { ${formatted ? 'Intl' : 'Locale'} } {
    let result = ""
    Locale.with { m => result = messages.gt_render_tag(m, b) }
    move result
}

${['str', 'bool', 'i8', 'i16', 'i32', 'i64', 'u8', 'u16', 'u32', 'u64', 'f32', 'f64'].map(primitive).join('\n')}

${nested ? fragments() + '\n\n' : ''}${definitions.join('\n\n')}`;
}
