import {
  getLocaleDirection,
  getLocaleProperties,
  resolveCanonicalLocale,
  type CustomMapping,
} from '@generaltranslation/format';
import { literal } from './render.js';

// Keep each catalog key even when ICU uses a different locale code.
export function localeConfig(locales: string[], mapping?: CustomMapping) {
  const fallback = locales[0]!;
  const canonical = new Map(
    locales.map((code) => [code, resolveCanonicalLocale(code, mapping)])
  );
  const rtl = locales.filter(
    (code) => getLocaleDirection(canonical.get(code)!) === 'rtl'
  );
  const selectors = new Map<string, string>();
  const normalize = (tag: string) => tag.toLowerCase().replaceAll('_', '-');
  for (const code of locales) selectors.set(normalize(code), code);
  for (const [code, tag] of canonical) {
    if (!selectors.has(normalize(tag))) selectors.set(normalize(tag), code);
  }
  const choices = [...selectors]
    .sort(([a], [b]) => b.length - a.length)
    .map(
      ([tag, code]) =>
        `    if key == ${literal(tag)} || key.starts_with(${literal(tag + '-')}) { return ${literal(code)} }`
    );
  function lookup(
    fn: string,
    result: string,
    expr: (code: string, index: number) => string
  ) {
    const arms = locales.map(
      (code, i) =>
        `        ${i === 0 ? '_' : literal(code)} => ${expr(code, i)},`
    );
    return `pub fn ${fn}(locale: str) -> ${result} {
    match resolve(locale) {
${[...arms.slice(1), arms[0]].join('\n')}
    }
}`;
  }
  const properties = lookup('properties', 'gt.Locale', (code) => {
    const tag = canonical.get(code)!;
    const p = getLocaleProperties(code, canonical.get(fallback), mapping);
    return `gt.Locale {
            code: ${literal(code)}, canonical: ${literal(tag)}, rtl: ${rtl.includes(code)},
            name: ${literal(p.name)}, native_name: ${literal(p.nativeName)}, emoji: ${literal(p.emoji)},
            language: ${literal(p.languageCode)}, region_code: ${literal(p.regionCode)}, script: ${literal(p.scriptCode)}
        }`;
  });
  const next = lookup('next_locale', 'str', (_, i) =>
    literal(locales[(i + 1) % locales.length]!)
  );
  const output = `pub fn default_locale() -> str { ${literal(fallback)} }
pub fn locales() -> Vec<str> { [${locales.map(literal).join(', ')}] }

pub fn resolve(locale: str) -> str {
${locales.map((l) => '    if locale == ' + literal(l) + ' { return ' + literal(l) + ' }').join('\n')}
    let key = gt.fold_locale(locale)
${choices.join('\n')}
    default_locale()
}

pub fn is_rtl(locale: str) -> bool {
${rtl.length ? '    let lang = resolve(locale)\n    ' + rtl.map((locale) => 'lang == ' + literal(locale)).join(' || ') : '    false'}
}

${next}

${properties}`;
  return { canonical, output };
}
