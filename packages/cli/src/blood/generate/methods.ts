import type { BloodMessage } from '../parse/readBloodMessages.js';
import { identifier, literal, type Fields } from './render.js';
import type { MessageTree } from '@generaltranslation/icu';
import { tagBindings } from '../parse/tagBindings.js';

export const translator = (packed: boolean) => `pub struct Translator {
    priv locale: str${packed ? '\n    priv packs: gt.Packs = gt.packs()' : ''}
}

pub fn bind(locale: str) -> Translator { Translator { locale: resolve(locale) } }
pub fn Translator.language(m: Translator) -> str { m.locale.clone() }
pub fn Translator.properties(m: Translator) -> gt.Locale { properties(m.locale) }
pub fn Translator.is_rtl(m: Translator) -> bool { is_rtl(m.locale) }`;

export const deferred = `pub struct Message { source: str }
pub fn msg(source: str) -> Message { Message { source: source.clone() } }
pub fn Message.render(m: Message, locale: str) -> str { t(locale, m.source) }
pub fn Translator.msg(m: Translator, source: str) -> Message { msg(source) }
pub fn Translator.render(m: Translator, message: Message) -> str { m.text(message.source) }
pub fn Translator.select(m: Translator, source: str) -> str { m.text(source) }`;

export function inlineLookup(entries: Map<string, string>, rich: boolean) {
  const cases = [...entries].map(
    ([source, name]) => `        ${literal(source)} => ${name}(m),`
  );
  const fallback = rich
    ? '{ let out = gt.rich(); out.push(source); move out }'
    : 'source.clone()';
  const method = rich ? 'rich' : 'text';
  const result = rich ? 'gt.Rich' : 'str';
  const body = !cases.length
    ? rich
      ? fallback
      : '{ ' + fallback + ' }'
    : `{
    match source {
${cases.join('\n')}
        _ => ${fallback}
    }
}`;
  return `pub fn Translator.${method}(m: Translator, source: str) -> ${result} ${body}
pub fn ${rich ? 'T' : 't'}(locale: str, source: str) -> ${result} { bind(locale).${method}(source) }`;
}

const reserved = new Set([
  'gt_label',
  'gt_render_tag',
  'default_locale',
  'locales',
  'resolve',
  'is_rtl',
  'properties',
  'next_locale',
  't',
  'T',
  'msg',
  'Message',
  'bind',
  'Translator',
  'text',
  'rich',
  'select',
  'language',
  'render',
  'pack_path',
  'load',
  'has_pack',
]);

export function fieldName(name: string) {
  if (reserved.has(name) || /^(gt_inline_|Args_|Links_)/.test(name)) {
    throw new Error(`"${name}" is reserved by gt-blood. Rename this message`);
  }
  return identifier(name);
}

// Inline calls use Blood's trailing record syntax. The source text is a literal at the
// call site. The generated method renders only validated trees, never the argument string.
export function signature(message: BloodMessage, name: string, fields: Fields) {
  const declaration: string[] = [];
  const args = new Map(fields);
  const result = message.rich ? 'gt.Rich' : 'str';
  const needs = [...fields.values()].some((type) => type !== 'str')
    ? ' needs { gt.Intl }'
    : '';
  let extra = '';
  let count: string | undefined;
  if (message.inline === 'format') extra = ', template: str';
  if (message.inline === 'plural' || message.inline === 'ordinal') {
    args.delete('count');
    const type = message.fractional
      ? 'gt.Fractional'
      : message.inline === 'ordinal'
        ? 'gt.Ordinal'
        : 'i64';
    extra = ', quantity: ' + type;
    count = type === 'i64' ? 'quantity' : 'quantity.value';
    for (const key of message.branches ?? []) {
      if (args.has(key))
        throw new Error(
          `"${key}" is also used as a branch name. Choose a different argument name`
        );
      args.set(identifier(key), key === 'offset' ? 'i64' : 'str');
    }
  }
  const record = [...args].map(([key, type]) => key + ': ' + type);
  const params = args.size ? ', values: Args_' + name : '';
  if (args.size) {
    if (args.size <= 8 && ![...args.values()].includes('str'))
      declaration.push('@derive(Copy)');
    declaration.push(`pub struct Args_${name} { ${record.join(', ')} }`);
  }
  if (message.name && !message.inline) {
    declaration.push(
      `pub fn ${name}(locale: str${params}) -> ${result}${needs} { bind(locale).${name}(${args.size ? 'values' : ''}) }`
    );
  }
  const fn = message.name ? 'pub fn Translator.' + name : 'priv fn ' + name;
  declaration.push(
    `${fn}(m: Translator${extra}${params}) -> ${result}${needs} {`
  );
  return { declaration, count, args, record, needs, extra };
}

// Require one application action per unique source tag, including nested tags.
// The language controls order. Only application code can create a Msg.
export function links(
  tree: MessageTree,
  name: string,
  sig: ReturnType<typeof signature>,
  scoped: string[]
) {
  const tags = tagBindings(tree, sig.args.keys());
  if (!tags.size) return '';
  const record = [
    ...sig.record,
    ...[...tags.values()].map((key) => key + ': Msg'),
  ];
  const params = [...sig.args.keys()].map((key) => key + ': bindings.' + key);
  if (sig.extra) params.unshift(sig.count ? 'quantity' : 'template');
  const actions = [...tags].map(
    ([tag, key]) =>
      `gt.Action { tag: ${literal(tag)}, msg: move bindings.${key} }`
  );
  if (!sig.extra) {
    // The service borrows captured bindings. Give the argument record its own strings.
    const args = [...sig.args].map(
      ([key, type]) =>
        key + ': bindings.' + key + (type === 'str' ? '.clone()' : '')
    );
    scoped.push(`pub fn ${name}_links<Msg: std.Clone>(move bindings: messages.Links_${name}<Msg>) -> gt.Interactive<Msg> needs { ${sig.needs ? 'Intl' : 'Locale'} } {
    let text = gt.rich()
    Locale.with { m => text = m.${name}(${args.join(', ')}) }
    gt.interactive(move text, [${actions.join(', ')}])
}`);
  }
  return `pub struct Links_${name}<Msg> { ${record.join(', ')} }
pub fn Translator.${name}_links<Msg: std.Clone>(m: Translator${sig.extra}, move bindings: Links_${name}<Msg>) -> gt.Interactive<Msg>${sig.needs} {
    let text = m.${name}(${params.join(', ')})
    gt.interactive(move text, [${actions.join(', ')}])
}`;
}

// Let reusable templates share the locale and packs of the current view.
// Keep bindings available on messages.Translator even for names used by t.
export function scopedField(
  name: string,
  sig: ReturnType<typeof signature>,
  rich: boolean
) {
  if (
    [
      'begin',
      'unit',
      'derive',
      'Derived',
      'num',
      'date',
      'time',
      'currency',
      'part',
      'Locale',
      'Intl',
      'For',
      'Loaded',
      'Builder',
      'Slot',
      'Part',
      'Fragment',
      'Plural',
      'Ordinal',
      'Fractional',
      'PluralParts',
      'FractionalParts',
      'OrdinalParts',
    ].includes(name) ||
    name.startsWith('Format_')
  )
    return '';
  return `pub fn ${name}(${sig.args.size ? 'values: messages.Args_' + name : ''}) -> ${rich ? 'gt.Rich' : 'str'} needs { ${sig.needs ? 'Intl' : 'Locale'} } {
    let result = ${rich ? 'gt.rich()' : '""'}
    Locale.with { m => result = m.${name}(${sig.args.size ? 'values' : ''}) }
    move result
}`;
}
