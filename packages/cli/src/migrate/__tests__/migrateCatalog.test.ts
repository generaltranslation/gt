import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { Updates } from 'generaltranslation';
import { hashSource } from 'generaltranslation/id';
import { icuToMessage } from '@generaltranslation/icu/convert';
import { createInlineUpdates } from '../../react/parse/createInlineUpdates.js';
import { createDictionaryUpdates } from '../../react/parse/createDictionaryUpdates.js';
import { matchFiles } from '../../fs/matchFiles.js';
import { Libraries } from '../../types/libraries.js';
import { configureCustomMapping } from '../../utils/api.js';
import type { GTParsingFlags } from '../../types/parsing.js';
import legacySource from './fixtures/legacy/en.json' with { type: 'json' };
import legacyFr from './fixtures/legacy/fr.json' with { type: 'json' };
import legacyDe from './fixtures/legacy/de.json' with { type: 'json' };
import {
  getLegacyPlainTextHash,
  isPlainIcuText,
  migrateCatalog,
  type CatalogEntryMetadata,
  type CurrentCatalog,
} from '../migrateCatalog.js';

vi.mock('../../fs/matchFiles.js', () => ({ matchFiles: vi.fn() }));

const TREE: CatalogEntryMetadata = { dataFormat: 'MESSAGE_TREE' };
const treeHash = (source: unknown, options: object = {}) =>
  hashSource({
    source: source as string,
    ...options,
    dataFormat: 'MESSAGE_TREE',
  });
const icuHash = (source: string, options: object = {}) =>
  hashSource({ source, ...options, dataFormat: 'ICU' });

/** A current catalog of message trees, keyed by their real hashes. */
function treeCatalog(
  messages: { source: unknown; options?: Record<string, unknown> }[]
): CurrentCatalog {
  const catalog: CurrentCatalog = { entries: {}, metadata: {} };
  for (const { source, options = {} } of messages) {
    const hash = treeHash(source, options);
    catalog.entries[hash] = source;
    catalog.metadata[hash] = {
      ...TREE,
      ...(options.context !== undefined && {
        context: options.context as string,
      }),
      ...(options.maxChars !== undefined && {
        maxChars: options.maxChars as number,
      }),
    };
  }
  return catalog;
}

describe('getLegacyPlainTextHash', () => {
  // The legacy hashes are what the released pre-samsara packages
  // (generaltranslation@9.5.15, gt-i18n@1.0.47) give `t()` with these options.
  it.each([
    ['plain text', 'Save', {}, 'ab72d114d0d156a9', '762fcce45b65eea9'],
    [
      'a context',
      'Save',
      { context: 'button' },
      '3638c6269a914b05',
      '98c53370a6119642',
    ],
    [
      'maxChars',
      'Read more about pricing',
      { maxChars: 12 },
      'ebb62b7d36df296e',
      '7e2394b8fce0e7e1',
    ],
    [
      'a negative maxChars',
      'Read more about pricing',
      { maxChars: -12 },
      'ebb62b7d36df296e',
      '7e2394b8fce0e7e1',
    ],
    [
      'requiresReview',
      'Delete account',
      { requiresReview: true },
      'dedfcaa38764e985',
      'e17c3ee00d07552d',
    ],
    ['a comma', 'Hello, world', {}, '42f51e0d39196cab', '2aea9d3fbbe982b6'],
  ])(
    'gives the pre-samsara hash of a message with %s',
    (_name, source, options, hash, legacyHash) => {
      expect(treeHash(source, options)).toBe(hash);
      const { requiresReview: _requiresReview, ...metadata } =
        options as Record<string, unknown>;
      expect(
        getLegacyPlainTextHash(hash, source, { ...TREE, ...metadata })
      ).toBe(legacyHash);
    }
  );

  it('finds the requiresReview a message set, which GTJSON metadata does not record', () => {
    const hash = treeHash('Delete account', { requiresReview: true });
    expect(getLegacyPlainTextHash(hash, 'Delete account', TREE)).toBe(
      icuHash('Delete account', { requiresReview: true })
    );
  });

  it.each([
    ['an ICU string', 'Save', { dataFormat: 'ICU' }],
    ['JSX', 'Save', { dataFormat: 'JSX' }],
    ['no metadata', 'Save', undefined],
    ['a tree with values', ['Hello, ', ['name'], '!'], TREE],
    ['text with braces', 'Press {Enter}', TREE],
    ['text with a tag', '<b>Hi</b>', TREE],
    ['text with a doubled apostrophe', "It''s", TREE],
  ])('is undefined for %s', (_name, source, metadata) => {
    expect(
      getLegacyPlainTextHash(treeHash(source), source, metadata)
    ).toBeUndefined();
  });

  it('is undefined when the hash is not the hash of the source and options', () => {
    expect(
      getLegacyPlainTextHash('0123456789abcdef', 'Save', TREE)
    ).toBeUndefined();
    expect(
      getLegacyPlainTextHash(
        treeHash('Save', { context: 'button' }),
        'Save',
        TREE
      )
    ).toBeUndefined();
  });
});

describe('isPlainIcuText', () => {
  it.each([
    ['Save', true],
    ["Don't save", true],
    ['a < b', true],
    ['x <1> y', true],
    ['50% # off', true],
    ["end '", true],
    ['', true],
    ['Press {Enter}', false],
    ['Hello {name}', false],
    ['<b>Hi</b>', false],
    ["It''s", false],
    ["a '{' b", false],
    ['{', false],
  ])('%j → %s', (text, expected) => {
    expect(isPlainIcuText(text)).toBe(expected);
  });
});

describe('migrateCatalog', () => {
  it('moves the translation of a plain-text message to its new hash', () => {
    const current = treeCatalog([{ source: 'Save' }]);
    const migration = migrateCatalog(
      current,
      {
        source: { [icuHash('Save')]: 'Save' },
        translations: { fr: { [icuHash('Save')]: 'Enregistrer' } },
      },
      ['fr']
    );
    expect(migration.matches).toEqual({
      [treeHash('Save')]: { kind: 'plain-text', legacyHash: icuHash('Save') },
    });
    expect(migration.locales.fr).toEqual({
      translations: { [treeHash('Save')]: 'Enregistrer' },
      missing: [],
      rejected: [],
      complete: true,
    });
  });

  it('keeps the context, maxChars and requiresReview of each message apart', () => {
    const current = treeCatalog([
      { source: 'Save' },
      { source: 'Save', options: { context: 'button' } },
      { source: 'Save', options: { maxChars: 4 } },
      { source: 'Save', options: { requiresReview: true } },
    ]);
    const legacyKeys = [
      icuHash('Save'),
      icuHash('Save', { context: 'button' }),
      icuHash('Save', { maxChars: 4 }),
      icuHash('Save', { requiresReview: true }),
    ];
    const migration = migrateCatalog(
      current,
      {
        source: Object.fromEntries(legacyKeys.map((key) => [key, 'Save'])),
        translations: {
          fr: Object.fromEntries(
            legacyKeys.map((key, index) => [key, `Enregistrer ${index}`])
          ),
        },
      },
      ['fr']
    );
    expect(migration.locales.fr.translations).toEqual({
      [treeHash('Save')]: 'Enregistrer 0',
      [treeHash('Save', { context: 'button' })]: 'Enregistrer 1',
      [treeHash('Save', { maxChars: 4 })]: 'Enregistrer 2',
      [treeHash('Save', { requiresReview: true })]: 'Enregistrer 3',
    });
  });

  it('reads the legacy translation as ICU text', () => {
    const current = treeCatalog([{ source: 'Save the draft' }]);
    const legacyHash = icuHash('Save the draft');
    const migration = migrateCatalog(
      current,
      {
        source: { [legacyHash]: 'Save the draft' },
        translations: {
          fr: { [legacyHash]: "Enregistrer l''ébauche '{'brouillon'}'" },
        },
      },
      ['fr']
    );
    expect(migration.locales.fr.translations).toEqual({
      [treeHash('Save the draft')]: "Enregistrer l'ébauche {brouillon}",
    });
  });

  it.each([
    ["''Bonjour", "'Bonjour"],
    ["a '<' b '>'", 'a < b >'],
    ["a '{ b", 'a { b'],
    ['# Nr. #', '# Nr. #'],
    ['I <3 you', 'I <3 you'],
  ])('reads %j as the text the legacy runtime rendered', (value, text) => {
    const current = treeCatalog([{ source: 'Save' }]);
    const migration = migrateCatalog(
      current,
      {
        source: { [icuHash('Save')]: 'Save' },
        translations: { fr: { [icuHash('Save')]: value } },
      },
      ['fr']
    );
    expect(migration.locales.fr.translations).toEqual({
      [treeHash('Save')]: text,
    });
  });

  it.each([
    ['has a variable', 'Enregistrer {name}', 'ICU syntax its source does not'],
    [
      'has a tag',
      'Enregistrer <b>maintenant</b>',
      'ICU syntax its source does not',
    ],
    ['is not valid ICU', 'Enregistrer {', 'not a valid ICU string'],
    ['is not a string', ['Enregistrer'], 'not an ICU string'],
    ['is empty', '', 'empty'],
  ])('leaves out a legacy translation that %s', (_name, value, reason) => {
    const current = treeCatalog([{ source: 'Save' }]);
    const migration = migrateCatalog(
      current,
      {
        source: { [icuHash('Save')]: 'Save' },
        translations: { fr: { [icuHash('Save')]: value } },
      },
      ['fr']
    );
    expect(migration.locales.fr.translations).toEqual({});
    expect(migration.locales.fr.complete).toBe(false);
    expect(migration.locales.fr.rejected).toEqual([
      { hash: treeHash('Save'), reason: expect.stringContaining(reason) },
    ]);
  });

  it('does not match a message whose legacy entry has other text', () => {
    // A legacy key is a hash, so check the text it holds as well.
    const current = treeCatalog([{ source: 'Save' }]);
    const migration = migrateCatalog(
      current,
      {
        source: { [icuHash('Save')]: 'Sauver' },
        translations: { fr: { [icuHash('Save')]: 'Enregistrer' } },
      },
      ['fr']
    );
    expect(migration.matches).toEqual({});
    expect(migration.unmatched).toEqual([treeHash('Save')]);
  });

  it('leaves messages with values or ICU syntax to translate', () => {
    const tree = ['Hello, ', ['name'], '!'];
    const current = treeCatalog([
      { source: tree },
      { source: 'Press {Enter}' },
    ]);
    const migration = migrateCatalog(
      current,
      {
        source: {
          [icuHash('Hello, {name}!')]: 'Hello, {name}!',
          [icuHash('Press {Enter}')]: 'Press {Enter}',
        },
        translations: {
          fr: {
            [icuHash('Hello, {name}!')]: 'Bonjour, {name} !',
            [icuHash('Press {Enter}')]: 'Appuyez sur {Enter}',
          },
        },
      },
      ['fr']
    );
    expect(migration.matches).toEqual({});
    expect(migration.unmatched).toEqual([
      treeHash(tree),
      treeHash('Press {Enter}'),
    ]);
    expect(migration.locales.fr.complete).toBe(false);
  });

  it('keeps the translation of an entry whose hash did not change', () => {
    const dictionaryHash = icuHash('Welcome, {name}');
    const jsxHash = hashSource({ source: 'Shared', dataFormat: 'JSX' });
    const current: CurrentCatalog = {
      entries: { [dictionaryHash]: 'Welcome, {name}', [jsxHash]: 'Shared' },
      metadata: {
        [dictionaryHash]: { dataFormat: 'ICU' },
        [jsxHash]: { dataFormat: 'JSX' },
      },
    };
    const migration = migrateCatalog(
      current,
      {
        source: { [dictionaryHash]: 'Welcome, {name}', [jsxHash]: 'Shared' },
        translations: {
          fr: { [dictionaryHash]: 'Bienvenue, {name}', [jsxHash]: 'Partagé' },
        },
      },
      ['fr']
    );
    expect(migration.matches).toEqual({
      [dictionaryHash]: { kind: 'same-hash' },
      [jsxHash]: { kind: 'same-hash' },
    });
    expect(migration.locales.fr.translations).toEqual({
      [dictionaryHash]: 'Bienvenue, {name}',
      [jsxHash]: 'Partagé',
    });
  });

  it('checks a kept message tree translation as the platform does', () => {
    const source = [
      ['count', 'plural', { one: [0, ' file'], other: [0, ' files'] }],
    ];
    const current = treeCatalog([{ source }]);
    const hash = treeHash(source);
    const fits = [
      [
        'count',
        'plural',
        {
          one: [0, ' fichier'],
          many: [0, ' fichiers'],
          other: [0, ' fichiers'],
        },
      ],
    ];
    const lacksMany = [
      ['count', 'plural', { one: [0, ' fichier'], other: [0, ' fichiers'] }],
    ];
    const legacy = (translation: unknown) => ({
      source: { [hash]: source },
      translations: { fr: { [hash]: translation } },
    });
    expect(
      migrateCatalog(current, legacy(fits), ['fr']).locales.fr.translations
    ).toEqual({
      [hash]: fits,
    });
    expect(
      migrateCatalog(current, legacy(lacksMany), ['fr']).locales.fr.rejected
    ).toEqual([
      { hash, reason: expect.stringContaining('does not fit its source') },
    ]);
    expect(
      migrateCatalog(current, legacy('Un fichier'), ['fr']).locales.fr.rejected
    ).toEqual([
      { hash, reason: expect.stringContaining('does not fit its source') },
    ]);
  });

  it('trusts an unchanged hash even when the stored source differs in fields the hash ignores', () => {
    const jsxHash = hashSource({ source: 'Shared', dataFormat: 'JSX' });
    const current: CurrentCatalog = {
      entries: { [jsxHash]: 'Shared' },
      metadata: { [jsxHash]: { dataFormat: 'JSX' } },
    };
    const migration = migrateCatalog(
      current,
      {
        source: { [jsxHash]: { c: 'Shared', i: 1 } },
        translations: { fr: { [jsxHash]: 'Partagé' } },
      },
      ['fr']
    );
    expect(migration.locales.fr.translations).toEqual({ [jsxHash]: 'Partagé' });
  });

  it('checks a translation with the canonical code of an aliased locale', () => {
    const source = [
      ['count', 'plural', { one: [0, ' file'], other: [0, ' files'] }],
    ];
    const hash = treeHash(source);
    const lacksMany = [
      ['count', 'plural', { one: [0, ' fichier'], other: [0, ' fichiers'] }],
    ];
    configureCustomMapping({ french: { code: 'fr' } });
    let migration: ReturnType<typeof migrateCatalog>;
    try {
      migration = migrateCatalog(
        treeCatalog([{ source }]),
        {
          source: { [hash]: source },
          translations: { french: { [hash]: lacksMany } },
        },
        ['french']
      );
    } finally {
      configureCustomMapping(undefined);
    }
    // French plural rules apply, which need `many`
    expect(migration.locales.french.rejected).toEqual([
      { hash, reason: expect.stringContaining('many') },
    ]);
  });

  it('rejects a translation it cannot check instead of failing', () => {
    const source = [
      ['count', 'plural', { one: [0, ' file'], other: [0, ' files'] }],
    ];
    const hash = treeHash(source);
    const migration = migrateCatalog(
      treeCatalog([{ source }]),
      {
        source: { [hash]: source },
        translations: { 'not a locale': { [hash]: source } },
      },
      ['not a locale']
    );
    expect(migration.locales['not a locale'].rejected).toEqual([
      { hash, reason: expect.stringContaining('does not fit its source') },
    ]);
  });

  const pluralTree = icuToMessage(
    '{n, plural, =0 {No files} one {# file} other {# files}}'
  ).tree;
  it.each([
    [
      'ru',
      '{n, plural, =0 {Нет} one {# файл} few {# файла} many {# файлов} other {# файла}}',
      true,
    ],
    [
      'ru',
      '{n, plural, =0 {Нет} one {# файл} many {# файлов} other {# файла}}',
      false,
    ],
    [
      'ar',
      '{n, plural, =0 {لا} one {ملف} two {ملفان} few {# ملفات} many {# ملفًا} other {# ملف}}',
      false,
    ],
    [
      'pl',
      '{n, plural, =0 {Brak} one {# plik} few {# pliki} other {# pliku}}',
      false,
    ],
    ['ja', '{n, plural, =0 {なし} other {#件}}', true],
    [
      'fr',
      '{n, plural, one {# fichier} many {# fichiers} other {# fichiers}}',
      false,
    ],
  ])(
    'carries a kept %s tree only when the platform would accept it (%#)',
    (locale, icu, carried) => {
      const hash = treeHash(pluralTree);
      const { locales } = migrateCatalog(
        treeCatalog([{ source: pluralTree }, { source: 'Save' }]),
        {
          source: { [hash]: pluralTree, [icuHash('Save')]: 'Save' },
          translations: {
            [locale]: {
              [hash]: icuToMessage(icu).tree,
              [icuHash('Save')]: 'X',
            },
          },
        },
        [locale]
      );
      expect(Object.hasOwn(locales[locale].translations, hash)).toBe(carried);
      expect(locales[locale].complete).toBe(carried);
    }
  );

  it.each([[5], [[]], [{ a: 1 }], [true]])(
    'does not carry a legacy translation %j of a string that is not a string',
    (value) => {
      const hash = icuHash('Hi');
      const { locales } = migrateCatalog(
        {
          entries: { [hash]: 'Hi' },
          metadata: { [hash]: { dataFormat: 'ICU' } },
        },
        { source: { [hash]: 'Hi' }, translations: { fr: { [hash]: value } } },
        ['fr']
      );
      expect(locales.fr.translations).toEqual({});
      expect(locales.fr.complete).toBe(false);
    }
  );

  it('keeps a __proto__ hash as an own key', () => {
    const json = '{"__proto__":"Hi"}';
    const migration = migrateCatalog(
      {
        entries: JSON.parse(json),
        metadata: JSON.parse('{"__proto__":{"dataFormat":"ICU"}}'),
      },
      {
        source: JSON.parse(json),
        translations: { fr: JSON.parse('{"__proto__":"Salut"}') },
      },
      ['fr']
    );
    expect(Object.keys(migration.matches)).toEqual(['__proto__']);
    expect(
      JSON.parse(JSON.stringify(migration.locales.fr.translations))
    ).toEqual(JSON.parse('{"__proto__":"Salut"}'));
  });

  it('treats a null legacy translation as missing', () => {
    const jsxHash = hashSource({ source: 'Shared', dataFormat: 'JSX' });
    const { locales } = migrateCatalog(
      {
        entries: { [jsxHash]: 'Shared' },
        metadata: { [jsxHash]: { dataFormat: 'JSX' } },
      },
      {
        source: { [jsxHash]: 'Shared' },
        translations: { fr: { [jsxHash]: null } },
      },
      ['fr']
    );
    expect(locales.fr).toEqual({
      translations: {},
      missing: [jsxHash],
      rejected: [],
      complete: false,
    });
  });

  it('reports each locale on its own', () => {
    const current = treeCatalog([{ source: 'Save' }, { source: 'Cancel' }]);
    const legacy = {
      source: { [icuHash('Save')]: 'Save', [icuHash('Cancel')]: 'Cancel' },
      translations: {
        fr: {
          [icuHash('Save')]: 'Enregistrer',
          [icuHash('Cancel')]: 'Annuler',
        },
        de: { [icuHash('Save')]: 'Speichern' },
      },
    };
    const { locales } = migrateCatalog(current, legacy, ['fr', 'de', 'ja']);
    expect(locales.fr.complete).toBe(true);
    expect(locales.de).toEqual({
      translations: { [treeHash('Save')]: 'Speichern' },
      missing: [treeHash('Cancel')],
      rejected: [],
      complete: false,
    });
    expect(locales.ja).toEqual({
      translations: {},
      missing: [treeHash('Save'), treeHash('Cancel')],
      rejected: [],
      complete: false,
    });
  });

  it('ignores a legacy key named like an object property', () => {
    const current = treeCatalog([{ source: 'Save' }]);
    const migration = migrateCatalog(
      current,
      { source: JSON.parse('{"__proto__": "Save"}'), translations: {} },
      ['fr']
    );
    expect(migration.unmatched).toEqual([treeHash('Save')]);
  });
});

describe('migrateCatalog on a real legacy catalog', () => {
  // fixtures/legacy holds the `en.json` that the legacy CLI (gt@2.28.3)
  // generated for an app written with `gt()`, `msg()` and a dictionary, and
  // fake translations of it (see fixtures/legacy/README.md). The app below is
  // part of the same app rewritten with tagged templates, extracted by the
  // current CLI.
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-migrate-'));
  afterAll(() => fs.rmSync(projectDir, { recursive: true, force: true }));
  const i18nEntry = path.resolve(
    import.meta.dirname,
    '../../../../i18n/src/index'
  );
  fs.writeFileSync(
    path.join(projectDir, 'gt.d.ts'),
    `export * from '${i18nEntry}';
import type { GT } from '${i18nEntry}';
export declare function useGT(): GT;
`
  );
  fs.writeFileSync(
    path.join(projectDir, 'tsconfig.json'),
    JSON.stringify({
      files: [],
      compilerOptions: {
        strict: true,
        jsx: 'preserve',
        paths: { 'gt-*': ['./gt.d.ts'] },
      },
    })
  );
  const appFile = path.join(projectDir, 'App.tsx');
  fs.writeFileSync(
    appFile,
    `import { msg, n, part, plural, useGT } from 'gt-next';

export const navLinks = [msg\`Home\`, msg\`Shop\`, msg\`Orders\`];
export const outOfStock = msg({ context: 'Product availability badge' })\`Out of stock\`;
export const lowStock = msg\`Almost gone\`;

export function App({ orderId, count }: { orderId: string; count: number }) {
  const t = useGT();
  return [
    t\`Help center\`,
    t\`Sign in\`,
    t\`Search products\`,
    t\`Mark all as read\`,
    t\`Email address\`,
    t\`Track package\`,
    t\`Your orders\`,
    t({ context: 'Save button in the settings form' })\`Save\`,
    t({ context: 'Discount label, as in save 20%' })\`Save\`,
    t({ maxChars: 24 })\`Delete account\`,
    // Values, so it is translated again
    t\`Order #\${{ orderId }}\`,
    t\`\${plural({ count }, { one: part\`\${n} item\`, other: part\`\${n} items\` })}\`,
    // Edited: other text, context or maxChars than any legacy message
    t\`Help centre\`,
    t({ context: 'Footer link' })\`Sign in\`,
    t({ maxChars: 40 })\`Delete account\`,
  ];
}
`
  );

  async function extractCurrentCatalog(): Promise<CurrentCatalog> {
    vi.mocked(matchFiles).mockReturnValue([appFile]);
    const errors: string[] = [];
    const inline = await createInlineUpdates(
      Libraries.GT_NEXT,
      false,
      undefined,
      {} as GTParsingFlags,
      { conditionNames: [] },
      []
    );
    expect(inline.errors).toEqual([]);
    const dictionary = await createDictionaryUpdates(
      path.join(import.meta.dirname, 'fixtures/legacy/dictionary.json'),
      errors,
      [],
      undefined,
      []
    );
    expect(errors).toEqual([]);
    const catalog: CurrentCatalog = { entries: {}, metadata: {} };
    for (const update of [...inline.updates, ...dictionary] as Updates) {
      const { hash, context, maxChars } = update.metadata;
      catalog.entries[hash as string] = update.source;
      catalog.metadata[hash as string] = {
        dataFormat: update.dataFormat,
        ...(context !== undefined && { context: context as string }),
        ...(maxChars !== undefined && { maxChars: maxChars as number }),
      };
    }
    return catalog;
  }

  // Legacy hashes from fixtures/legacy/en.json, by the text and options they had.
  const legacyPlainText: [string, Record<string, unknown>, string][] = [
    ['Home', {}, '2ecf88ef9e8e4259'],
    ['Shop', {}, 'e4d2a41d27c49ad0'],
    ['Orders', {}, '64e9647d8379767b'],
    [
      'Out of stock',
      { context: 'Product availability badge' },
      '273902a55b863099',
    ],
    ['Almost gone', {}, '2548ab3bd542bc7e'],
    ['Help center', {}, '0df20c4461cf42ab'],
    ['Sign in', {}, '4681c4c9541539a4'],
    ['Search products', {}, '6df57099a35b36bb'],
    ['Mark all as read', {}, 'b78a7929feb88b2c'],
    ['Email address', {}, 'bd3deac54c2c3113'],
    ['Track package', {}, 'db2f6b2dfab743e3'],
    ['Your orders', {}, 'e96c0a48cc8b47f2'],
    [
      'Save',
      { context: 'Save button in the settings form' },
      'b3baf49bdf422cc0',
    ],
    ['Save', { context: 'Discount label, as in save 20%' }, 'fe691435bd365176'],
    ['Delete account', { maxChars: 24 }, 'd218025620554381'],
  ];
  const dictionaryHashes = [
    '9564e3123aec3de1', // footer.about
    'f7ff9265a69905f1', // footer.careers
    '3188bc3b3c4508bc', // footer.privacy
    '642a713bc3b12d8c', // footer.copyright
    'eb973c194940e6da', // footer.newsletter.title
    '4ed2aa55d6691d99', // footer.newsletter.subscribe
    '31105b18ab21aeb4', // footer.newsletter.subscribers
  ];

  it('moves each plain-text message to the hash the legacy CLI gave it', async () => {
    const current = await extractCurrentCatalog();
    const migration = migrateCatalog(
      current,
      { source: legacySource, translations: { fr: legacyFr, de: legacyDe } },
      ['fr', 'de']
    );

    const expected = Object.fromEntries(
      legacyPlainText.map(([text, options, legacyHash]) => [
        treeHash(text, options),
        { kind: 'plain-text', legacyHash },
      ])
    );
    for (const hash of dictionaryHashes) expected[hash] = { kind: 'same-hash' };
    expect(migration.matches).toEqual(expected);

    expect(migration.unmatched).toHaveLength(5);
    expect(migration.unmatched).toEqual(
      expect.arrayContaining([
        treeHash('Help centre'),
        treeHash('Sign in', { context: 'Footer link' }),
        treeHash('Delete account', { maxChars: 40 }),
      ])
    );

    for (const [locale, legacy] of Object.entries({
      fr: legacyFr,
      de: legacyDe,
    })) {
      const result = migration.locales[locale];
      expect(result.rejected).toEqual([]);
      expect(result.missing).toEqual([]);
      expect(result.complete).toBe(false);
      for (const [text, options, legacyHash] of legacyPlainText) {
        const value = (legacy as Record<string, string>)[legacyHash];
        expect(result.translations[treeHash(text, options)]).toBe(
          icuToMessage(value).tree
        );
      }
      for (const hash of dictionaryHashes) {
        expect(result.translations[hash]).toBe(
          (legacy as Record<string, unknown>)[hash]
        );
      }
    }
  });

  it('completes a locale when every message is carried', async () => {
    const current = await extractCurrentCatalog();
    for (const hash of Object.keys(current.entries)) {
      if (
        !Object.hasOwn(legacySource, hash) &&
        !legacyPlainText.some(
          ([text, options]) => treeHash(text, options) === hash
        )
      ) {
        delete current.entries[hash];
      }
    }
    const migration = migrateCatalog(
      current,
      { source: legacySource, translations: { fr: legacyFr } },
      ['fr']
    );
    expect(migration.unmatched).toEqual([]);
    expect(migration.locales.fr.complete).toBe(true);
  });
});
