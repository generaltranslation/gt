const ACCENTS = {
  a: 'à',
  b: 'ƀ',
  c: 'ç',
  d: 'ð',
  e: 'é',
  f: 'ƒ',
  g: 'ĝ',
  h: 'ĥ',
  i: 'î',
  j: 'ĵ',
  k: 'ķ',
  l: 'ļ',
  m: 'ɱ',
  n: 'ñ',
  o: 'ö',
  p: 'þ',
  q: 'ǫ',
  r: 'ŕ',
  s: 'š',
  t: 'ţ',
  u: 'û',
  v: 'ṽ',
  w: 'ŵ',
  x: 'ẋ',
  y: 'ý',
  z: 'ž',
  A: 'Å',
  B: 'Ɓ',
  C: 'Ç',
  D: 'Ð',
  E: 'É',
  F: 'Ƒ',
  G: 'Ĝ',
  H: 'Ĥ',
  I: 'Î',
  J: 'Ĵ',
  K: 'Ķ',
  L: 'Ļ',
  M: 'Ṁ',
  N: 'Ñ',
  O: 'Ö',
  P: 'Þ',
  Q: 'Ǫ',
  R: 'Ŕ',
  S: 'Š',
  T: 'Ţ',
  U: 'Û',
  V: 'Ṽ',
  W: 'Ŵ',
  X: 'Ẋ',
  Y: 'Ý',
  Z: 'Ž',
};
const VOWELS = new Set('aeiouAEIOU');
const BRANCH_KINDS = new Set(['select', 'plural', 'selectordinal']);
const HTML_CONTENT_PROP_KEYS = ['pl', 'ti', 'alt', 'arl'];
const LETTER = /[A-Za-z]/;
const MARKER_SLOT = '⟦\u0000⟧ ';
const MARKER_SLOT_JSON = JSON.stringify(MARKER_SLOT).slice(1, -1);

/** The prefix that marks the first text of each rendered alternative. */
export function pseudoMarker(locale) {
  return `⟦${locale}⟧ `;
}

/**
 * Accents every ASCII letter and repeats three of every four vowels (about
 * 30% longer for English); everything else, whitespace included, is kept.
 */
export function pseudoLocalizeText(text) {
  let out = '';
  let vowels = 0;
  for (const char of text) {
    const accented = ACCENTS[char];
    if (accented === undefined) {
      out += char;
    } else if (VOWELS.has(char) && vowels++ % 4 !== 3) {
      out += accented + accented;
    } else {
      out += accented;
    }
  }
  return out;
}

/**
 * Pseudo-localizes one catalog entry: JSX children or a message tree. Only
 * text changes; tags, ids, variables, branch keys and placeholder names are
 * kept. `onText(source, result)` sees each text that changed.
 */
export function pseudoLocalizeContent(content, locale, onText) {
  return transformContent(content, pseudoMarker(locale), onText);
}

/**
 * Pseudo-localizes a whole catalog once and returns `(locale) => json`, the
 * compact JSON of that locale's catalog.
 */
export function createPseudoCatalogSerializer(catalog) {
  if (JSON.stringify(catalog).includes(MARKER_SLOT_JSON)) {
    throw new Error('The source catalog contains the pseudo marker slot.');
  }
  const template = {};
  for (const key of Object.keys(catalog)) {
    template[key] = transformContent(catalog[key], MARKER_SLOT);
  }
  const json = JSON.stringify(template);
  return (locale) => json.replaceAll(MARKER_SLOT_JSON, pseudoMarker(locale));
}

function transformContent(content, marker, onText) {
  const state = { marker, marked: false, onText };
  return transformNode(content, state);
}

function transformText(text, state) {
  if (!LETTER.test(text)) return text;
  let result = pseudoLocalizeText(text);
  if (!state.marked) {
    state.marked = true;
    result = state.marker + result;
  }
  state.onText?.(text, result);
  return result;
}

function transformNode(node, state) {
  if (typeof node === 'string') return transformText(node, state);
  if (Array.isArray(node)) return transformList(node, state);
  if (node === null || typeof node !== 'object') return node;
  if ('v' in node) return node;
  return transformElement(node, state);
}

function transformList(list, state) {
  return list.map((item) =>
    Array.isArray(item)
      ? transformTuple(item, state)
      : transformNode(item, state)
  );
}

function transformTuple(tuple, state) {
  const kind = tuple[1];
  if (kind === 'tag') {
    const out = tuple.slice();
    out[2] = transformNode(tuple[2], state);
    return out;
  }
  if (BRANCH_KINDS.has(kind)) {
    const out = tuple.slice();
    out[2] = transformBranches(tuple[2], undefined, state);
    return out;
  }
  return tuple;
}

function transformElement(element, state) {
  const out = { ...element };
  const data = element.d;
  if (data !== undefined) {
    const nextData = { ...data };
    for (const key of HTML_CONTENT_PROP_KEYS) {
      if (typeof data[key] === 'string') {
        nextData[key] = transformContent(data[key], state.marker, state.onText);
      }
    }
    if (data.b !== undefined) {
      const children = { value: element.c };
      nextData.b = transformBranches(data.b, children, state);
      if ('c' in element) out.c = children.value;
    }
    out.d = nextData;
  }
  if ('c' in element && data?.b === undefined) {
    out.c = transformNode(element.c, state);
  }
  return out;
}

function transformBranches(branches, children, state) {
  const startMarked = state.marked;
  let allMarked = true;
  const visit = (value) => {
    state.marked = startMarked;
    const result = transformNode(value, state);
    allMarked &&= state.marked;
    return result;
  };
  const out = {};
  for (const key of Object.keys(branches)) out[key] = visit(branches[key]);
  if (children !== undefined && children.value !== undefined) {
    children.value = visit(children.value);
  }
  state.marked = allMarked;
  return out;
}
