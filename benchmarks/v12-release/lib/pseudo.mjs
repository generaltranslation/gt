import fs from 'node:fs';
import path from 'node:path';

const ACCENT_MAP = {
  a: 'à',
  e: 'é',
  i: 'î',
  o: 'ö',
  u: 'ü',
  c: 'ç',
  n: 'ñ',
  y: 'ý',
  s: 'š',
  z: 'ž',
  A: 'À',
  E: 'É',
  I: 'Î',
  O: 'Ö',
  U: 'Ü',
  C: 'Ç',
  N: 'Ñ',
  Y: 'Ý',
  S: 'Š',
  Z: 'Ž',
};

export const MARKER = '«fr» ';

export function accentText(str) {
  let depth = 0;
  let out = '';
  for (const ch of str) {
    if (ch === '{') depth++;
    else if (ch === '}') depth = Math.max(0, depth - 1);
    out += depth % 2 === 0 && ACCENT_MAP[ch] ? ACCENT_MAP[ch] : ch;
  }
  return out;
}

function transformNode(node, state) {
  if (typeof node === 'string') {
    const accented = accentText(node);
    if (!state.marked) {
      state.marked = true;
      return MARKER + accented;
    }
    return accented;
  }
  if (Array.isArray(node)) {
    // Nested arrays inside v12 message trees are variable/helper placeholders.
    return node.map((child) =>
      Array.isArray(child) ? child : transformNode(child, state)
    );
  }
  if (node && typeof node === 'object') {
    const out = { ...node };
    if ('c' in out) out.c = transformNode(out.c, state);
    if (out.d && out.d.b) {
      const b = {};
      for (const [key, val] of Object.entries(out.d.b)) {
        b[key] = transformNode(val, state);
      }
      out.d = { ...out.d, b };
    }
    return out;
  }
  return node;
}

export function pseudoLocalizeCatalog(enCatalog) {
  const fr = {};
  let unmarked = 0;
  for (const [hash, value] of Object.entries(enCatalog)) {
    const state = { marked: false };
    fr[hash] = transformNode(value, state);
    if (!state.marked) unmarked++;
  }
  return { fr, entries: Object.keys(fr).length, unmarked };
}

export function writePseudoFr(catalogDir) {
  const enPath = path.join(catalogDir, 'en.json');
  const frPath = path.join(catalogDir, 'fr.json');
  const en = JSON.parse(fs.readFileSync(enPath, 'utf8'));
  const { fr, entries, unmarked } = pseudoLocalizeCatalog(en);
  fs.writeFileSync(frPath, JSON.stringify(fr));
  return { entries, unmarked, enPath, frPath };
}
