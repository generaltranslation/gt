import { describe, expect, it } from 'vitest';
import {
  createPseudoCatalogSerializer,
  pseudoLocalizeContent,
  pseudoLocalizeText,
  pseudoMarker,
} from '../pseudo-localize.mjs';

describe('pseudoLocalizeText', () => {
  it('accents letters, lengthens vowels and keeps everything else', () => {
    expect(pseudoLocalizeText('Save')).toBe('Šààṽéé');
    expect(pseudoLocalizeText(' 3 items, 50%! ')).toBe(' 3 îîţééɱš, 50%! ');
    expect(pseudoLocalizeText('{name} #')).toBe('{ñààɱéé} #');
  });

  it('expands English text by about 30%', () => {
    const text = 'You have open invoices worth a lot of money this month';
    const ratio = [...pseudoLocalizeText(text)].length / text.length;
    expect(ratio).toBeGreaterThan(1.2);
    expect(ratio).toBeLessThan(1.4);
  });
});

describe('pseudoLocalizeContent', () => {
  it('marks a plain string message', () => {
    expect(pseudoLocalizeContent('Reports', 'fr')).toBe('⟦fr⟧ Ŕééþööŕţš');
  });

  it('keeps placeholders, counts and formatted nodes of a message tree', () => {
    const tree = [
      'Hello, ',
      ['name'],
      '! ',
      ['price', 'number', 'currency'],
      ['due', 'date', { day: 'numeric' }],
      [
        'n',
        'plural',
        { one: [0, ' item'], other: [0, ' items'], '=0': 'No items' },
        1,
      ],
      ['role', 'select', { admin: 'Admins', other: 'All' }],
      ['b', 'tag', 'bold'],
    ];
    expect(pseudoLocalizeContent(tree, 'de')).toEqual([
      '⟦de⟧ Ĥééļļöö, ',
      ['name'],
      '! ',
      ['price', 'number', 'currency'],
      ['due', 'date', { day: 'numeric' }],
      [
        'n',
        'plural',
        {
          one: [0, ' îîţééɱ'],
          other: [0, ' îîţééɱš'],
          '=0': 'Ñöö îîţééɱš',
        },
        1,
      ],
      ['role', 'select', { admin: 'ÅÅðɱîîñš', other: 'ÅÅļļ' }],
      ['b', 'tag', 'ƀööļð'],
    ]);
  });

  it('keeps tags, ids and variables of JSX children', () => {
    const jsx = [
      {
        t: 'h2',
        i: 1,
        c: ['Welcome back, ', { i: 2, v: 'v', k: 'name' }, '!'],
      },
      { t: 'p', i: 3, c: ['Due ', { i: 4, v: 'd' }] },
      true,
      null,
    ];
    expect(pseudoLocalizeContent(jsx, 'fr')).toEqual([
      {
        t: 'h2',
        i: 1,
        c: ['⟦fr⟧ Ŵééļçööɱéé ƀàçķ, ', { i: 2, v: 'v', k: 'name' }, '!'],
      },
      { t: 'p', i: 3, c: ['Ðûûéé ', { i: 4, v: 'd' }] },
      true,
      null,
    ]);
  });

  it('marks every branch of a JSX plural or select and keeps its keys', () => {
    const plural = {
      t: 'Plural',
      i: 1,
      d: {
        b: {
          one: { t: 'p', i: 2, c: 'One project' },
          other: { t: 'p', i: 2, c: [{ i: 3, v: 'n' }, ' projects'] },
        },
        t: 'p',
      },
    };
    expect(pseudoLocalizeContent(plural, 'fr')).toEqual({
      t: 'Plural',
      i: 1,
      d: {
        b: {
          one: { t: 'p', i: 2, c: '⟦fr⟧ ÖÖñéé þŕööĵéçţ' },
          other: {
            t: 'p',
            i: 2,
            c: [{ i: 3, v: 'n' }, '⟦fr⟧  þŕööĵééçţš'],
          },
        },
        t: 'p',
      },
    });
  });

  it('translates content props and keeps id references', () => {
    const input = { t: 'input', i: 1, d: { pl: 'Search', arb: 'label-id' } };
    expect(pseudoLocalizeContent(input, 'fr')).toEqual({
      t: 'input',
      i: 1,
      d: { pl: '⟦fr⟧ Šééààŕçĥ', arb: 'label-id' },
    });
  });

  it('reports each changed text with its result', () => {
    const seen = [];
    pseudoLocalizeContent(['Hi ', ['name'], '!'], 'fr', (source, result) =>
      seen.push([source, result])
    );
    expect(seen).toEqual([['Hi ', '⟦fr⟧ Ĥîî ']]);
  });
});

describe('createPseudoCatalogSerializer', () => {
  it('serializes each locale like pseudoLocalizeContent', () => {
    const catalog = {
      a: 'Reports',
      b: ['Settings saved for ', ['name']],
      c: { t: 'span', i: 1, c: 'Scale benchmark page canary' },
    };
    const serialize = createPseudoCatalogSerializer(catalog);
    for (const locale of ['fr', 'zh-TW']) {
      expect(JSON.parse(serialize(locale))).toEqual(
        Object.fromEntries(
          Object.entries(catalog).map(([key, content]) => [
            key,
            pseudoLocalizeContent(content, locale),
          ])
        )
      );
    }
    expect(serialize('fr')).toContain(pseudoMarker('fr'));
  });
});
