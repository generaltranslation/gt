import { createRng } from '../../../scale/lib/rng.mjs';

export const seed = 20261119;

const WORDS =
  `account action active activity address admin agent alert amount analysis answer app archive area
article audit author backup balance banner basic batch billing board branch budget build bundle button cache
calendar campaign card cart catalog category center change channel chart check client cloud code column comment
company config contact content contract copy cost country coupon create credit currency customer daily dashboard
data date deadline default delete delivery deploy design detail device digest discount display document domain
draft due edit editor email entry error estimate event export feature feedback field file filter folder form
format forward friday goal group guide header health help history holiday home hour image import inbox income
index invoice issue item job key label language layout lead ledger level license limit line link list locale
log login manager margin market media member menu message method metric milestone mobile module month monitor
name network note notice number offer office online open option order owner package page panel partner password
payment pending people period phone plan platform policy portal position post preview price primary priority
private product profile progress project public purchase query queue quota rate receipt record refund region
release report request resource result review role rule sale schedule score search season secure segment seller
service session setting share shipping signal source space staff stage status storage store summary supplier
support survey system table task team template tenant term ticket timeline title token topic total track trade
transfer trend trial update upload usage user value vendor version video view volume warning website week
widget window workflow workspace year`
    .split(/\s+/)
    .filter(Boolean);

const VERBS =
  `adds approves archives assigns blocks builds cancels changes checks closes collects confirms copies
creates deletes delivers downloads edits enables exports finds follows groups hides imports invites keeps
lists loads locks marks merges moves opens orders pauses prints publishes reads removes renames reopens
replaces reports requests resets restores reviews saves schedules sends shares shows signs sorts starts stores
submits syncs tags tracks updates uploads uses validates views watches writes`
    .split(/\s+/)
    .filter(Boolean);

const GLUE = [
  'the',
  'your',
  'this',
  'every',
  'each',
  'our',
  'any',
  'a new',
  'the next',
  'the last',
  'one',
  'some',
];
const TAILS = [
  'today',
  'for you',
  'on time',
  'in order',
  'by default',
  'right now',
  'once a day',
  'for now',
  'again',
  'later',
];

export function makeSpec({ messages: N, routes: R }) {
  const { next: rnd, pick, int } = createRng(seed);
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  const used = new Set();
  const unique = (make) => {
    for (;;) {
      const m = make();
      const k = JSON.stringify(m);
      if (!used.has(k)) {
        used.add(k);
        return m;
      }
    }
  };
  const words = (n) => Array.from({ length: n }, () => pick(WORDS)).join(' ');
  const sentenceText = (n) => {
    const subj = `${pick(GLUE)} ${pick(WORDS)}`;
    const obj = `${pick(GLUE)} ${words(Math.max(1, n - 4))}`;
    return cap(
      `${subj} ${pick(VERBS)} ${obj}${rnd() < 0.5 ? ' ' + pick(TAILS) : ''}.`
    );
  };
  const messages = {};
  let next = 0;
  const add = (m) => {
    const id = `m${next++}`;
    messages[id] = m;
    return id;
  };
  const makeMessage = (kind) =>
    unique(() => {
      switch (kind) {
        case 'label':
          return { kind, parts: [cap(words(int(1, 3)))] };
        case 'sentence':
          return { kind, parts: [sentenceText(int(5, 14))] };
        case 'var': {
          const s = sentenceText(int(5, 12)).slice(0, -1);
          const cut = s.indexOf(' ', int(3, Math.max(4, s.length - 4)));
          return cut > 0
            ? {
                kind,
                parts: [
                  s.slice(0, cut) + ' ',
                  { v: 'name' },
                  s.slice(cut) + '.',
                ],
              }
            : { kind, parts: [s + ' ', { v: 'name' }, '.'] };
        }
        case 'plural': {
          const noun = pick(WORDS);
          const rest = `${pick(VERBS).replace(/s$/, '')} ${pick(GLUE)} ${words(int(1, 3))}`;
          return {
            kind,
            n: rnd() < 0.5 ? 'count' : 'single',
            one: [{ v: 'count' }, ` ${noun} needs to ${rest}`],
            other: [{ v: 'count' }, ` ${noun}s need to ${rest}`],
          };
        }
        case 'rich': {
          const s = sentenceText(int(6, 14)).slice(0, -1).split(' ');
          const at = int(1, s.length - 2),
            len = int(1, Math.min(3, s.length - at - 1));
          return {
            kind,
            parts: [
              s.slice(0, at).join(' ') + ' ',
              { b: s.slice(at, at + len).join(' ') },
              ' ' + s.slice(at + len).join(' ') + '.',
            ],
          };
        }
      }
    });
  const KINDS = [
    ['label', 0.25],
    ['sentence', 0.35],
    ['var', 0.2],
    ['plural', 0.1],
    ['rich', 0.1],
  ];
  // Draw the shell before shuffling the message kinds to reproduce the launch corpus.
  const nav = Array.from({ length: R }, () => add(makeMessage('label')));
  const shell = Array.from({ length: 8 }, (_, i) =>
    add(makeMessage(i < 3 ? 'label' : i === 7 ? 'var' : 'sentence'))
  );
  const kinds = KINDS.flatMap(([kind, share]) =>
    Array(Math.round(share * N)).fill(kind)
  );
  for (let i = kinds.length - 1; i > 0; i--) {
    const j = int(0, i);
    [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
  }
  const nCommon = Math.min(100, Math.round(N * 0.03));
  const common = Array.from({ length: nCommon }, () =>
    add(makeMessage(kinds.pop()))
  );
  // Every other route also imports its neighboring group.
  const G = Math.ceil(R / 3);
  const nGroup = Math.round(N * 0.04);
  const groups = Array.from({ length: G }, (_, g) => ({
    id: `g${g}`,
    messages: [],
  }));
  for (let i = 0; i < nGroup; i++)
    groups[i % G].messages.push(add(makeMessage(kinds.pop())));
  const rest = N - next;
  const routes = Array.from({ length: R }, (_, r) => ({
    id: `r${r}`,
    heading: nav[r],
    groups: [],
    sections: [[], [], []],
  }));
  for (let i = 0; i < rest; i++) {
    const route = routes[i % R];
    const s = Math.floor(i / R) % 3;
    route.sections[s].push(add(makeMessage(kinds.pop())));
  }
  for (let r = 0; r < R; r++) {
    routes[r].groups.push(`g${Math.floor(r / 3) % G}`);
    if (r % 2 === 1) routes[r].groups.push(`g${(Math.floor(r / 3) + 1) % G}`);
  }
  return { nav, shell, common, groups, routes, messages };
}

export const VALUES = { name: 'Ada', count: 3, single: 1 };
const FR = {
  a: 'à',
  e: 'é',
  i: 'î',
  o: 'ô',
  u: 'û',
  y: 'ŷ',
  A: 'À',
  E: 'É',
  I: 'Î',
  O: 'Ô',
  U: 'Û',
  Y: 'Ŷ',
};

export function accent(text) {
  return text.replace(/[AaEeIiOoUuYy]/g, (c) => FR[c]);
}

function renderText(message, locale) {
  const { n, parts, one, other } = message;
  const branch = parts ?? (VALUES[n] === 1 ? one : other);
  return branch
    .map((part) => {
      if (part.v) return VALUES[part.v === 'count' ? n : part.v];
      const text = part.b ?? part;
      return locale === 'fr' ? accent(text) : text;
    })
    .join('');
}

export function expectedText(spec, locale) {
  const text = (ids) =>
    ids.map((id) => renderText(spec.messages[id], locale)).join('');
  const route = spec.routes[1];
  return {
    '[data-route="r1"]': text([
      route.heading,
      ...route.sections.flat(),
      ...route.groups.flatMap(
        (id) => spec.groups.find((group) => group.id === id).messages
      ),
      ...spec.common,
    ]),
    '[data-labels]': text(spec.shell.slice(0, 3)),
    nav: text(spec.nav),
    footer: text(spec.shell.slice(3)),
  };
}
