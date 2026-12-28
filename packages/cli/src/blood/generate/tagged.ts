import type { BloodMessage } from '../parse/readBloodMessages.js';
import { literal } from './render.js';

import { categories as branches } from '../parse/tagged.js';
function choice(name: 'Plural' | 'Ordinal') {
  const fields = branches.map(
    (key) => key + ': str' + (key === 'other' ? '' : ' = ""')
  );
  return `pub struct ${name} {
    n: i64
    ${fields.join('\n    ')}
}
impl Part for ${name} {
    fn append(value: ${name}, mut b: Builder) {
        b.step("${name === 'Plural' ? 'p' : 'o'}")
        ${branches.map((key) => 'b.step(value.' + key + ')').join('\n        ')}
        b.save(Slot { quantity: value.n })
    }
}`;
}

function primitive(type: string) {
  return `impl Part for ${type} {
    fn append(value: ${type}, mut b: Builder) {
        b.step("v")
        b.save(Slot { text: ${type === 'str' ? 'value.clone()' : '"$value"'} })
    }
}`;
}

export function taggedRuntime(
  tags: Map<NonNullable<BloodMessage['tag']>, string>
) {
  if (!tags.size) return '';
  // The interpolator receives literals and values in order. Compile those
  // events into a trie. Application data never participates in lookup.
  const transitions: Map<string, number>[] = [new Map()];
  const results = new Map<number, string>();
  let formatted = false;
  for (const [{ key, slots }, name] of tags) {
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
      if (kind === 'i64') formatted = true;
      const slot = i === 0 ? 'b.first' : 'b.rest[' + (i - 1) + ']';
      return (
        'v' +
        i +
        ': ' +
        slot +
        '.' +
        (kind === 'str' ? 'text.clone()' : 'quantity')
      );
    });
    const call =
      name + '(m' + (args.length ? ', ' + args.join(', ') : '') + ')';
    if (results.has(state) && results.get(state) !== call)
      throw new Error('Ambiguous Blood string tag');
    results.set(state, call);
  }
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
  return `pub fn gt_render_tag(m: Translator, b: t.Builder) -> str${formatted ? ' needs { gt.Intl }' : ''} {
    match b.state {
${[...results].map(([state, call]) => '        ' + state + ' => ' + call + ',').join('\n')}
        _ => "[Uncompiled message. Run gt blood.]"
    }
}

namespace t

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
pub struct Slot { text: str = "", quantity: i64 = 0 }
pub struct Builder {
    state: u64 = 0
    empty: bool = true
    first: Slot = Slot {}
    rest: Vec<Slot> = []
}
pub trait Part { fn append(value: Self, mut b: Builder) }

@interpolator
pub fn begin(holes: u64, static_bytes: u64) -> Builder {
    Builder {}
}

@interpolator
pub fn t.text.begin(holes: u64, static_bytes: u64) -> Builder {
    begin(holes, static_bytes)
}

priv fn Builder.step(mut b: Builder, value: str) {
    b.state = match b.state {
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

pub fn Builder.lit(mut b: Builder, value: str) { b.step(value) }

pub fn Builder.val<T: Part>(mut b: Builder, value: T) {
    Part.append(value, mut b)
}

pub fn Builder.finish(move b: Builder) -> str needs { ${formatted ? 'Intl' : 'Locale'} } {
    let result = ""
    Locale.with { m => result = messages.gt_render_tag(m, b) }
    move result
}

${['str', 'bool', 'i8', 'i16', 'i32', 'i64', 'u8', 'u16', 'u32', 'u64', 'f32', 'f64'].map(primitive).join('\n')}

${choice('Plural')}

${choice('Ordinal')}`;
}
