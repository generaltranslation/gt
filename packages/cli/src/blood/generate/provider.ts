import { literal } from './render.js';

// Each provider owns its locale index and immutable catalog handles.
// The sentinel lets an explicit locale skip the system lookup entirely.
export function provider(locales: string[], packed: boolean) {
  const initial = locales.length;
  const entries = locales.map(
    (code) => 'Catalog { locale: ' + literal(code) + ' }'
  );
  const indices = locales
    .slice(1)
    .map((code, i) => `        ${literal(code)} => ${i + 1},`);
  return `${packed ? 'pub' : 'priv'} struct Catalog {
    priv locale: str${packed ? '\n    priv packs: gt.Packs = gt.packs()' : ''}
}

priv fn gt_index(code: str) -> u64 {
    match code {
${indices.join('\n')}
        _ => 0
    }
}

priv service Locale {
    fn get() -> u64
    fn set(i: u64)
    fn with(i: u64, f: Catalog -> ())
}

priv fn gt_initial() -> std.cell.Cell<u64> { std.cell.Cell.new(${initial}u64) }
priv fn gt_catalogs() -> Vec<Catalog> { [${entries.join(', ')}] }

priv layer Locale.App: Locale {
    let active: std.cell.Cell<u64> = gt_initial()
    let catalogs: Vec<Catalog> = gt_catalogs()
    fn get() -> u64 { active.get() }
    fn set(i: u64) { active.set(i) }
    fn with(i: u64, f: Catalog -> ()) { f(catalogs[i]) }
}

pub bundle Intl = { Locale.App, gt.Intl }

priv fn gt_current() -> u64 needs { Intl } {
    let i = Locale.get()
    if i == ${initial} {
        let system = gt_index(resolve(gt.system_locale()))
        Locale.set(system)
        return system
    }
    i
}

pub fn set_locale(code: str) needs { Intl } { Locale.set(gt_index(resolve(code))) }

pub fn locale() -> str needs { Intl } {
    let code = ""
    Locale.with(gt_current()) { m => code = m.locale.clone() }
    move code
}
${packed ? '\n' + packLayer : ''}`;
}

// Borrow the pack only while its locale is active. All other locales
// delegate to the enclosing provider, including nested overrides.
const packLayer = `pub fn catalog(code: str) -> Catalog { Catalog { locale: resolve(code) } }

priv fn gt_pack_index(m: Catalog) -> u64 { gt_index(m.locale) }

pub layer Packs(m: view Catalog): Locale needs { Locale } {
    let index: u64 = gt_pack_index(m)
    fn with(i: u64, f: Catalog -> ()) {
        if i == index { f(m) }
        else { Locale.with(i, f) }
    }
    ..
}`;
