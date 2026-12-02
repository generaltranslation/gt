import { describe, expect, it } from 'vitest';
import { defaultDefaultLocale } from '@generaltranslation/format/internal';
import { defaultLocaleCookieName } from 'gt-i18n/internal/cookies';
import type { MessageTree } from '@generaltranslation/icu';
import { convertEnglishPluralFallback } from '../pluralFallback';
import {
  resolveSpliceConfig,
  type SpliceTranslationsState,
} from '../resolveSpliceConfig';
import {
  replaceSlotPlaceholders,
  rewriteSpliceChunk,
} from '../rewriteSpliceChunk';
import {
  createSlotPlaceholder,
  formatPaddedSlotAccess,
} from '../slotPlaceholders';

const GT_CONFIG = {
  locales: ['en', 'fr', 'zh'],
  files: { gt: { output: '/tmp/_gt/[locale].json' } },
};
const VITE = { framework: 'vite', compileTimeHash: true };

function createState(): SpliceTranslationsState {
  const state = resolveSpliceConfig(GT_CONFIG, { mode: 'splice' }, VITE);
  if ('error' in state) throw new Error(state.error);
  return state;
}

const HASH_A = '0123456789abcdef';
const HASH_B = '89abcdef01234567';
const HASH_C = 'fedcba9876543210';

describe('resolveSpliceConfig', () => {
  it('resolves the defaults', () => {
    expect(createState()).toMatchObject({
      defaultLocale: defaultDefaultLocale,
      targetLocales: ['fr', 'zh'],
      emit: 'runtime',
      hashStrategy: 'chunk',
      chunkPrefix: '/_gt',
      headersPrefix: '/_gt-headers',
      routing: 'cookie',
      documents: 'spa',
      cookieName: defaultLocaleCookieName,
      localeHeader: 'x-gt-locale',
      headerDeclaration: 'const __gt=',
    });
  });

  it('keeps the options it is given', () => {
    const state = resolveSpliceConfig(
      { ...GT_CONFIG, defaultLocale: 'fr', locales: ['fr', 'en-GB'] },
      {
        mode: 'splice',
        emit: 'static',
        hashStrategy: 'locale',
        chunkPrefix: '/l',
        headersPrefix: '/h',
        routing: 'path',
        documents: false,
        cookieName: 'lang',
        localeHeader: 'x-lang',
      },
      VITE
    );
    expect(state).toMatchObject({
      defaultLocale: 'fr',
      targetLocales: ['en-GB'],
      emit: 'static',
      hashStrategy: 'locale',
      chunkPrefix: '/l',
      headersPrefix: '/h',
      routing: 'path',
      documents: false,
      cookieName: 'lang',
      localeHeader: 'x-lang',
    });
  });

  it.each([
    [{ framework: 'webpack', compileTimeHash: true }, GT_CONFIG, 'webpack'],
    [
      { framework: 'vite', compileTimeHash: false },
      GT_CONFIG,
      'compileTimeHash',
    ],
    [VITE, { ...GT_CONFIG, files: {} }, 'files.gt.output'],
    [VITE, { ...GT_CONFIG, locales: ['en'] }, 'no locale other'],
    [VITE, { ...GT_CONFIG, locales: ['en', 'fr_FR'] }, 'fr_FR'],
  ])('fails for %o', (build, gtConfig, reason) => {
    const state = resolveSpliceConfig(gtConfig, { mode: 'splice' }, build);
    expect(state).toEqual({ error: expect.stringContaining(reason) });
  });

  it('fails for live switching, which is not supported yet', () => {
    const state = resolveSpliceConfig(
      GT_CONFIG,
      { mode: 'splice', liveSwitch: true },
      VITE
    );
    expect(state).toEqual({ error: expect.stringContaining('liveSwitch') });
  });
});

describe('slot placeholders', () => {
  it('pads a slot access to the length of the quoted placeholder', () => {
    const quoted = JSON.stringify(createSlotPlaceholder(HASH_A));
    expect(quoted).toHaveLength(27);
    expect(formatPaddedSlotAccess(3, quoted.length)).toBe(
      '__gt[3]                    '
    );
    expect(formatPaddedSlotAccess(12, 27)).toHaveLength(27);
  });
});

describe('rewriteSpliceChunk', () => {
  const placeholder = (hash: string, quote = '"') =>
    `${quote}${createSlotPlaceholder(hash)}${quote}`;
  const CODE = [
    `render(${placeholder(HASH_C)}, a);`,
    `t({ $_tree: ${placeholder(HASH_A, "'")}, $_spliced: true });`,
    `jsx(T, { _spliced: ${placeholder(HASH_B, '`')} }); x(${placeholder(HASH_C)});`,
  ].join('\n');

  function record(state: SpliceTranslationsState, order: string[]) {
    const values: Record<string, unknown> = {
      [HASH_A]: ['Save'],
      [HASH_B]: null,
      [HASH_C]: 'Hello',
    };
    for (const hash of order) {
      state.slots.set(hash, {
        hash,
        kind: values[hash] === null ? 'jsx' : 'tree',
        defaultValue: values[hash],
      });
    }
  }

  it('writes the header and keeps every column', () => {
    const state = createState();
    record(state, [HASH_A, HASH_B, HASH_C]);
    const rewritten = rewriteSpliceChunk(CODE, 'assets/a.js', state)!;
    const [header, ...lines] = rewritten.split('\n');
    expect(header).toBe('const __gt=[["Save"],null,"Hello"];');
    expect(lines.map((line) => line.length)).toEqual(
      CODE.split('\n').map((line) => line.length)
    );
    expect(lines.join('\n')).toBe(
      [
        'render(__gt[2]                    , a);',
        't({ $_tree: __gt[0]                    , $_spliced: true });',
        'jsx(T, { _spliced: __gt[1]                     }); x(__gt[2]                    );',
      ].join('\n')
    );
    expect(state.chunkSlots.get('assets/a.js')).toEqual([
      HASH_A,
      HASH_B,
      HASH_C,
    ]);
  });

  it('numbers the slots by hash, whatever order they were recorded in', () => {
    const first = createState();
    record(first, [HASH_C, HASH_B, HASH_A]);
    const second = createState();
    record(second, [HASH_B, HASH_A, HASH_C]);
    expect(rewriteSpliceChunk(CODE, 'a.js', first)).toBe(
      rewriteSpliceChunk(CODE, 'a.js', second)
    );
    expect(first.chunkSlots).toEqual(second.chunkSlots);
  });

  it('defaults a slot it has no record of to null', () => {
    const state = createState();
    expect(replaceSlotPlaceholders(CODE, 'a.js', state)?.headerLine).toBe(
      'const __gt=[null,null,null];\n'
    );
  });

  it('escapes line separators, which would end the header line', () => {
    const state = createState();
    state.slots.set(HASH_A, {
      hash: HASH_A,
      kind: 'tree',
      defaultValue: 'a b c\nd',
    });
    expect(
      replaceSlotPlaceholders(placeholder(HASH_A), 'a.js', state)?.headerLine
    ).toBe('const __gt=["a\\u2028b\\u2029c\\nd"];\n');
  });

  it('leaves a chunk without placeholders', () => {
    expect(
      rewriteSpliceChunk('x("@gt/slot:nothex")', 'a.js', createState())
    ).toBe(null);
  });
});

describe('convertEnglishPluralFallback', () => {
  it('turns `one` into the exact matches English means by it', () => {
    const tree: MessageTree = [
      'You have ',
      ['count', 'plural', { one: ['#', ' item'], other: [0, ' items'] }],
    ];
    expect(convertEnglishPluralFallback(tree)).toEqual([
      'You have ',
      [
        'count',
        'plural',
        { '=1': ['#', ' item'], '=-1': ['#', ' item'], other: [0, ' items'] },
      ],
    ]);
  });

  it('keeps an exact match the message has', () => {
    const tree: MessageTree = [
      ['n', 'plural', { '=1': 'Just one', one: 'One', other: 'Many' }],
    ];
    expect(convertEnglishPluralFallback(tree)).toEqual([
      ['n', 'plural', { '=1': 'Just one', '=-1': 'One', other: 'Many' }],
    ]);
  });

  it('moves the exact matches by the offset', () => {
    const tree: MessageTree = [
      ['n', 'plural', { one: 'You and one other', other: 'You and others' }, 1],
    ];
    expect(convertEnglishPluralFallback(tree)).toEqual([
      [
        'n',
        'plural',
        {
          '=2': 'You and one other',
          '=0': 'You and one other',
          other: 'You and others',
        },
        1,
      ],
    ]);
  });

  it('converts plurals nested in branches and tags', () => {
    const tree: MessageTree = [
      [
        'gender',
        'select',
        {
          female: [['n', 'plural', { one: 'She has one', other: 'She has #' }]],
          other: [['b', 'tag', [['n', 'plural', { one: 'one', other: '#' }]]]],
        },
      ],
    ];
    expect(convertEnglishPluralFallback(tree)).toEqual([
      [
        'gender',
        'select',
        {
          female: [
            [
              'n',
              'plural',
              { '=1': 'She has one', '=-1': 'She has one', other: 'She has #' },
            ],
          ],
          other: [
            [
              'b',
              'tag',
              [['n', 'plural', { '=1': 'one', '=-1': 'one', other: '#' }]],
            ],
          ],
        },
      ],
    ]);
  });

  it('leaves ordinals and strings as they are', () => {
    const ordinal: MessageTree = [
      ['n', 'selectordinal', { one: '#st', other: '#th' }],
    ];
    expect(convertEnglishPluralFallback(ordinal)).toEqual(ordinal);
    expect(convertEnglishPluralFallback('Save')).toBe('Save');
  });

  it('converts the plurals of JSX children', () => {
    const children = [
      'Cart: ',
      {
        t: 'Plural',
        i: 1,
        d: {
          t: 'p',
          b: { one: { t: 'b', i: 2, c: 'One item' }, other: 'Items' },
        },
      },
    ];
    expect(convertEnglishPluralFallback(children)).toEqual([
      'Cart: ',
      {
        t: 'Plural',
        i: 1,
        d: {
          t: 'p',
          b: {
            '=1': { t: 'b', i: 2, c: 'One item' },
            '=-1': { t: 'b', i: 2, c: 'One item' },
            other: 'Items',
          },
        },
      },
    ]);
  });
});
