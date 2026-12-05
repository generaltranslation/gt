import {
  capitalize,
  jsxSignature,
  pluralize,
  stringSignature,
} from './copy.mjs';

function tEntry(lines, { needs = [], imports = [] } = {}) {
  const wrapped = ['<T>', ...lines.map((line) => `  ${line}`), '</T>'];
  return {
    signature: jsxSignature(wrapped),
    value: {
      lines: wrapped,
      needs,
      imports: ['T', ...imports],
      usesT: false,
      usesM: false,
    },
  };
}

function stringEntry(text, render, context = '') {
  return {
    signature: stringSignature(text, context),
    value: {
      lines: [render],
      needs: text.includes('${{ name }}') ? ['name'] : [],
      imports: [],
      usesT: true,
      usesM: false,
    },
  };
}

const kinds = {
  rich: ({ copy, label, noun }) =>
    tEntry([
      `<h3>${copy.heading(label, noun)}</h3>`,
      `<p>${copy.sentence(label, noun)}</p>`,
    ]),
  variable: ({ copy, label, noun }) =>
    tEntry(
      [
        `<p>`,
        `  ${copy.verb()} ${copy.adjective()} ${pluralize(noun)} shared by <Var>{name}</Var> in the ${label} ${copy.tail()}.`,
        `</p>`,
      ],
      { needs: ['name'], imports: ['Var'] }
    ),
  number: ({ copy, label, noun }) =>
    tEntry(
      [
        `<p>`,
        `  The ${label} tracks <Num>{count}</Num> ${copy.adjective()} ${pluralize(noun)} ${copy.tail()}.`,
        `</p>`,
      ],
      { needs: ['count'], imports: ['Num'] }
    ),
  currency: ({ copy, label, noun }) =>
    tEntry(
      [
        `<p>`,
        `  ${capitalize(copy.adjective())} ${pluralize(noun)} in the ${label} total{' '}`,
        `  <Currency currency='USD'>{amount}</Currency> ${copy.tail()}.`,
        `</p>`,
      ],
      { needs: ['amount'], imports: ['Currency'] }
    ),
  date: ({ copy, label, noun }) =>
    tEntry(
      [
        `<p>`,
        `  The next ${copy.adjective()} ${noun} in the ${label} is due{' '}`,
        `  <DateTime>{dueDate}</DateTime>.`,
        `</p>`,
      ],
      { needs: ['dueAt'], imports: ['DateTime'] }
    ),
  plural: ({ copy, label, noun }) => {
    const adjective = copy.adjective();
    const status = copy.status();
    return tEntry(
      [
        `<Plural`,
        `  n={count}`,
        `  one={<p>One ${adjective} ${noun} in the ${label} ${status}.</p>}`,
        `>`,
        `  <p>`,
        `    <Num>{count}</Num> ${adjective} ${pluralize(noun)} in the ${label} ${status}.`,
        `  </p>`,
        `</Plural>`,
      ],
      { needs: ['count'], imports: ['Plural', 'Num'] }
    );
  },
  select: ({ copy, label, noun }) => {
    const plural = pluralize(noun);
    return tEntry(
      [
        `<Select`,
        `  value={tier}`,
        `  pro={<span>Pro ${plural} in the ${label} ${copy.tail()}</span>}`,
        `  enterprise={<span>Enterprise ${plural} in the ${label} ${copy.tail()}</span>}`,
        `>`,
        `  <span>Free ${plural} in the ${label} ${copy.tail()}</span>`,
        `</Select>`,
      ],
      { needs: ['tier'], imports: ['Select'] }
    );
  },
  plain: ({ copy, label, noun }) => {
    const text = copy.sentence(label, noun);
    return stringEntry(text, `<p>{t\`${text}\`}</p>`);
  },
  interpolated: ({ copy, label, noun }) => {
    const text = `${copy.verb()} ${copy.adjective()} ${pluralize(noun)} for \${{ name }} in the ${label}`;
    return stringEntry(text, `<p>{t\`${text}\`}</p>`);
  },
  context: ({ copy, label, noun }) => {
    const text = copy.action(label, noun);
    return stringEntry(
      text,
      `<button type='button'>{t({ context: 'button' })\`${text}\`}</button>`,
      'button'
    );
  },
  attribute: ({ copy, label, noun }) => {
    const text = `Search ${copy.adjective()} ${pluralize(noun)} in the ${label}`;
    return stringEntry(
      text,
      `<input type='search' aria-label={t\`${text}\`} />`
    );
  },
};

const weights = [
  ['rich', 12],
  ['variable', 10],
  ['number', 8],
  ['currency', 6],
  ['date', 6],
  ['plural', 8],
  ['select', 6],
  ['plain', 14],
  ['interpolated', 10],
  ['context', 4],
  ['attribute', 4],
  ['message', 12],
];
const totalWeight = weights.reduce((sum, [, weight]) => sum + weight, 0);

function pickKind(rng) {
  let roll = rng.next() * totalWeight;
  for (const [kind, weight] of weights) {
    roll -= weight;
    if (roll < 0) return kind;
  }
  return weights[0][0];
}

function messageEntry(catalog, rng) {
  const entry = rng.pick(catalog.entries);
  return {
    lines: [`<p>{m(${catalog.exportName}.${entry.key})}</p>`],
    needs: [],
    imports: [],
    usesT: false,
    usesM: true,
    catalog,
  };
}

export function createEntries({ copy, rng, label, nouns, catalogs, count }) {
  const entries = [];
  for (let index = 0; index < count; index++) {
    const kind = pickKind(rng);
    if (kind === 'message' && catalogs.length > 0) {
      entries.push(messageEntry(rng.pick(catalogs), rng));
      continue;
    }
    const build = kinds[kind === 'message' ? 'plain' : kind];
    entries.push(
      copy.unique((qualifier) =>
        build({
          copy,
          label: `${label}${qualifier}`,
          noun: rng.pick(nouns),
        })
      )
    );
  }
  return entries;
}

export function canaryEntry(copy, kind, text) {
  const built = tEntry([`<span data-bench-canary='${kind}'>${text}</span>`]);
  copy.claim(built.signature);
  return built.value;
}

export function headingEntry(copy, text, tag = 'h1') {
  return copy.unique((qualifier) =>
    tEntry([`<${tag}>${text}${qualifier}</${tag}>`])
  );
}

export function stringLabel(copy, text, context = '') {
  return copy.unique((qualifier) => {
    const value = `${text}${qualifier}`;
    return { signature: stringSignature(value, context), value };
  });
}
