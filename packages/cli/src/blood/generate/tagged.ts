import {
  categories as branches,
  isChoiceCall,
  type Tagged,
} from '../parse/tagged.js';
import { fragments, literalInput } from './parts.js';
import type { RenderCall } from './provider.js';
import { literal } from './render.js';

// The extractor and the native interpolator visit branches in the same
// canonical order, regardless of the order of fields in a Blood struct.
function choices(names: string[], exact: string[], mixed: boolean) {
  if (!names.length) return [];
  const keys = [...exact, ...branches];
  // Defaulting to a literal keeps omitted branches from allocating fragment builders.
  const params = keys.map((_, i) => 'B' + i);
  const declaration = mixed
    ? '<' +
      params.map((p) => p + ': Branch + Discard = ' + literalInput).join(', ') +
      '>'
    : '';
  const bounds = mixed ? params.map((p) => p + ': Branch') : [];
  const constraints = mixed ? '<' + bounds.join(', ') + '>' : '';
  const args = mixed ? '<' + params.join(', ') + '>' : '';
  const fields = keys.map((key, i) => {
    const type = mixed ? params[i] : literalInput;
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
  const definitions: string[] = [];
  if (names.some(isChoiceCall)) {
    // Blood lowers all labeled arguments to one struct after the positional count.
    definitions.push(`${mixed ? '@derive(Copy)\n' : ''}priv struct Forms${declaration} {
    ${fields.join('\n    ')}
}

priv fn gt_choice${constraints}(kind: str, move count: Slot, value: Forms${args}) -> str needs { Intl } {
    let b = Builder {}
    b.step("")
    b.step(kind)
    b.save(move count)
    ${steps.join('\n    ')}
    b.step("")
    b.finish()
}`);
  }
  for (const name of names) {
    const fractional = name.toLowerCase() === 'fractional';
    const type = fractional ? 'f64' : 'i64';
    const slot = fractional ? 'decimal' : 'quantity';
    const step = name.charAt(0).toLowerCase();
    if (isChoiceCall(name)) {
      definitions.push(`pub fn ${name}${constraints}(n: ${type}, value: Forms${args}) -> str needs { Intl } {
    gt_choice("${step}", Slot { ${slot}: n }, value)
}`);
      continue;
    }
    const record = name + args;
    definitions.push(`${mixed ? '@derive(Copy)\n' : ''}pub struct ${name}${declaration} {
    n: ${type}
    ${fields.join('\n    ')}
}
impl<${['Place', ...bounds].join(', ')}> Part<Place> for ${record} {
    fn append(value: ${record}, mut b: Builder) {
        b.step("${step}")
        b.save(Slot { ${slot}: value.n })
        ${steps.join('\n        ')}
    }
}`);
  }
  return definitions;
}

function formatter(name: string) {
  const numeric = name === 'num' || name === 'currency' || name === 'unit';
  const type = numeric ? 'f64' : 'i64';
  const marker = 'Format_' + name;
  const option =
    name === 'currency' ? 'code' : name === 'unit' ? 'unit' : 'style';
  return `pub struct ${marker} { value: ${type}, style: str }
pub fn ${name}(value: ${type}, ${option}: ${literalInput}${option !== 'style' ? '' : ' = ""'}) -> ${marker} {
    ${marker} { value, style: ${option}.clone() }
}
impl<Place> Part<Place> for ${marker} {
    fn append(value: ${marker}, mut b: Builder) {
        b.step("${name}")
        b.step(value.style)
        b.save(Slot { ${numeric ? 'decimal' : 'quantity'}: value.value })
    }
}`;
}

// The alternatives are literals, but Blood passes the selected value to derive at runtime.
const derived = `pub struct Derived { value: str }
pub fn derive(value: str) -> Derived { Derived { value: value.clone() } }
impl<Place> Part<Place> for Derived {
    fn append(value: Derived, mut b: Builder) {
        b.step("d")
        b.step(value.value)
    }
}`;

function primitive(type: string) {
  return `impl<Place> Part<Place> for ${type} {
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
function plain(render: RenderCall) {
  return `pub struct Builder { priv text: str = "" }

${begin()}

pub fn Builder.lit(mut b: Builder, value: ${literalInput}) { b.text = value.clone() }

pub fn Builder.finish(move b: Builder) -> str needs { Intl } {
    ${render('gt_label', ', b.text')}
}`;
}

export function taggedRuntime(tags: Map<Tagged, string>, render: RenderCall) {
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
      // Every state is the root or an index pushed below.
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
  let quantity = false;
  let decimal = false;
  for (const [{ key, slots, helpers: used, exact: extra }, name] of tags) {
    if (key.length === 1 && typeof key[0] === 'string') {
      literalTags.set(key[0], name);
      continue;
    }
    for (const kind of used ?? []) helpers.add(kind);
    for (const field of extra ?? []) exact.add(field);
    const state = insert(key);
    const args = slots.map((kind, i) => {
      if (kind === 'i64') quantity = true;
      if (kind === 'f64') decimal = true;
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
  if (!results.size) return labels(literalTags) + '\n\n' + plain(render);
  const direct = literalTags.size ? labels(literalTags) + '\n\n' : '';
  const slotFields = ['text: str = ""'];
  if (quantity) slotFields.push('quantity: i64 = 0');
  if (decimal) slotFields.push('decimal: f64 = 0.0');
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
  const sorted = [...helpers].sort();
  const choiceNames = sorted.filter((name) => isChoiceCall(name.toLowerCase()));
  const definitions = choices(choiceNames, [...exact].sort(), nested);
  for (const kind of sorted) {
    if (choiceNames.includes(kind) || kind === 'COUNT') continue;
    definitions.push(kind === 'derive' ? derived : formatter(kind));
  }
  return `${direct}priv fn gt_render_tag(m: Catalog, b: Builder) -> str${quantity || decimal ? ' needs { gt.Intl }' : ''} {
    match b.state {
        ${labelState} => ${direct ? 'gt_label(m, b.first.text)' : 'b.first.text.clone()'},
${[...results].map(([state, call]) => '        ' + state + ' => ' + call + ',').join('\n')}
        _ => "[Uncompiled message. Run gt blood.]"
    }
}

priv struct Slot { ${slotFields.join(', ')} }
pub struct Builder {
    priv state: u64 = 0
    priv empty: bool = true
    priv first: Slot = Slot {}
    priv rest: Vec<Slot> = []
}
priv trait Part<Place> { fn append(value: Self, mut b: Builder) }

${begin(`Builder { state: if holes == 0 { ${labelState} } else { 0 } }`)}

${advance(false)}${nested ? '\n\n' + advance(true) : ''}

priv fn Builder.save(mut b: Builder, move slot: Slot) {
    if b.empty {
        b.first = move slot
        b.empty = false
    } else { b.rest.push(move slot) }
}

pub fn Builder.lit(mut b: Builder, value: ${literalInput}) {
    if b.state == ${labelState} { b.first.text = value.clone() }
    else { b.step(value) }
}

pub fn Builder.val<T: Part<Builder>>(mut b: Builder, value: T) {
    Part.append(value, mut b)
}

pub fn Builder.finish(move b: Builder) -> str needs { Intl } {
    ${render('gt_render_tag', ', b')}
}

${['str', 'bool', 'i8', 'i16', 'i32', 'i64', 'u8', 'u16', 'u32', 'u64', 'f32', 'f64'].map(primitive).join('\n')}

${nested ? fragments(helpers.has('COUNT'), exact.size > 0) + '\n\n' : ''}${definitions.join('\n\n')}`;
}
