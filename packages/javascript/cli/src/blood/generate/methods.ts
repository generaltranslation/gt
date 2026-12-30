import type { RenderCall } from './provider.js';
import type { MessageTree } from '@generaltranslation/icu';
import { tagBindings } from '../parse/tagBindings.js';
import { identifier, literal, type Fields } from './render.js';

const reserved = new Set([
  'default_locale',
  'locales',
  'resolve',
  'is_rtl',
  'properties',
  'next_locale',
  'locale',
  'set_locale',
  'catalog',
  'Catalog',
  'Packs',
  'Locale',
  'Intl',
  'begin',
  'Builder',
  'Slot',
  'Part',
  'Fragment',
  'Branch',
  'Count',
  'COUNT',
  'Forms',
  'part',
  'derive',
  'Derived',
  'num',
  'unit',
  'currency',
  'date',
  'time',
  'plural',
  'ordinal',
  'fractional',
  'Plural',
  'Ordinal',
  'Fractional',
]);

export function fieldName(name: string) {
  if (reserved.has(name) || /^(gt_|Args_|Links_|Format_)/.test(name)) {
    throw new Error(`"${name}" is reserved by gt-blood. Rename this message`);
  }
  return identifier(name);
}

function record(fields: Fields) {
  return [...fields].map(([key, type]) => key + ': ' + type);
}

// Both tags and declarations compile to a single private renderer. Only
// explicit @derive fields expose a named entry point in the t namespace.
export function signature(
  name: string,
  fields: Fields,
  rich: boolean,
  declared: boolean,
  render: RenderCall
) {
  const lines: string[] = [];
  const result = rich ? 'gt.Rich' : 'str';
  const numeric = [...fields.values()].some((type) => type !== 'str');
  const params = fields.size ? 'values: Args_' + name : '';
  if (fields.size) {
    if (fields.size <= 8 && ![...fields.values()].includes('str'))
      lines.push('@derive(Copy)');
    lines.push(
      `${declared ? 'pub' : 'priv'} struct Args_${name} { ${record(fields).join(', ')} }`
    );
  }
  const renderer = declared ? 'gt_field_' + name : name;
  if (declared) {
    lines.push(`pub fn ${name}(${params}) -> ${result} needs { Intl } {
    ${render(renderer, params ? ', values' : '', rich)}
}`);
  }
  lines.push(
    `priv fn ${renderer}(m: Catalog${params ? ', ' + params : ''}) -> ${result}${numeric ? ' needs { gt.Intl }' : ''} {`
  );
  return lines;
}

// Only application code can create a Msg. The translation controls run order.
export function links(tree: MessageTree, name: string, fields: Fields) {
  const tags = tagBindings(tree, fields.keys());
  const params = [
    ...record(fields),
    ...[...tags.values()].map((key) => key + ': Msg'),
  ];
  const args = [...fields].map(
    ([key, type]) =>
      key + ': ' + (type === 'str' ? 'move ' : '') + 'bindings.' + key
  );
  const actions = [...tags].map(
    ([tag, key]) =>
      `gt.Action { tag: ${literal(tag)}, msg: move bindings.${key} }`
  );
  const method = name === 'bindings' || name === 'text' ? 't.' + name : name;
  // Generic Copy is conditional on the action type also being Copy.
  const copy = params.length <= 8 && ![...fields.values()].includes('str');
  return `${copy ? '@derive(Copy)\n' : ''}pub struct Links_${name}<Msg> { ${params.join(', ')} }
pub fn ${name}_links<Msg: std.Clone>(move bindings: Links_${name}<Msg>) -> gt.Interactive<Msg> needs { Intl } {
    let text = ${method}(${args.join(', ')})
    gt.interactive(move text, [${actions.join(', ')}])
}`;
}
