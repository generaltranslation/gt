import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { Updates } from 'generaltranslation';
import type { JsxChildren } from '@generaltranslation/format';
import { hashSource } from 'generaltranslation/id';
import { getPluralForm } from 'generaltranslation/internal';
import { icuToMessage } from '@generaltranslation/icu/convert';
import { createInlineUpdates } from '../../react/parse/createInlineUpdates.js';
import { createDictionaryUpdates } from '../../react/parse/createDictionaryUpdates.js';
import { matchFiles } from '../../fs/matchFiles.js';
import { Libraries } from '../../types/libraries.js';
import type { GTParsingFlags } from '../../types/parsing.js';
import { configureCustomMapping } from '../../utils/api.js';
import legacySource from './fixtures/legacy/en.json' with { type: 'json' };
import legacyFr from './fixtures/legacy/fr.json' with { type: 'json' };
import legacyDe from './fixtures/legacy/de.json' with { type: 'json' };
import {
  getLegacyPlainTextHash,
  isPlainIcuText,
  migrateCatalog,
  type CatalogEntryMetadata,
  type CurrentCatalog,
  type LocalEdit,
} from '../migrateCatalog.js';

vi.mock('../../fs/matchFiles.js', () => ({ matchFiles: vi.fn() }));

const TREE: CatalogEntryMetadata = { dataFormat: 'MESSAGE_TREE' };
const noEdits = new Map<string, ReadonlyMap<string, LocalEdit>>();
const edits = (locale: string, ...hashes: string[]) =>
  new Map([
    [locale, new Map(hashes.map((hash) => [hash, 'changed' as LocalEdit]))],
  ]);
const treeHash = (source: unknown, options: object = {}) =>
  hashSource({
    source: source as string,
    ...options,
    dataFormat: 'MESSAGE_TREE',
  });
type LegacyFormat = Parameters<typeof getLegacyPlainTextHash>[3];
const formatHash = (
  dataFormat: LegacyFormat,
  source: string,
  options: object = {}
) => hashSource({ source, ...options, dataFormat });
const icuHash = (source: string, options: object = {}) =>
  formatHash('ICU', source, options);
const stringHash = (source: string, options: object = {}) =>
  formatHash('STRING', source, options);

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
        getLegacyPlainTextHash(hash, source, { ...TREE, ...metadata }, 'ICU')
      ).toBe(legacyHash);
    }
  );

  it.each([
    ['plain text', 'Save', {}],
    ['a context', 'Save', { context: 'button' }],
    ['maxChars', 'Read more about pricing', { maxChars: 12 }],
    ['braces', 'Press {Enter}', {}],
    ['a tag', '<b>Hi</b>', {}],
    ['a doubled apostrophe', "It''s", {}],
  ])('gives the STRING hash of a message with %s', (_name, source, options) => {
    const hash = getLegacyPlainTextHash(
      treeHash(source, options),
      source,
      { ...TREE, ...options },
      'STRING'
    );
    expect(hash).toBe(hashSource({ source, ...options, dataFormat: 'STRING' }));
    expect(hash).not.toBe(icuHash(source, options));
  });

  it.each(['ICU', 'STRING'] as const)(
    'finds the requiresReview a message set, which GTJSON metadata does not record (%s)',
    (format) => {
      const hash = treeHash('Delete account', { requiresReview: true });
      expect(getLegacyPlainTextHash(hash, 'Delete account', TREE, format)).toBe(
        formatHash(format, 'Delete account', { requiresReview: true })
      );
    }
  );

  const notPlainText: [string, unknown, CatalogEntryMetadata | undefined][] = [
    ['an ICU string', 'Save', { dataFormat: 'ICU' }],
    ['JSX', 'Save', { dataFormat: 'JSX' }],
    ['no metadata', 'Save', undefined],
    ['a tree with values', ['Hello, ', ['name'], '!'], TREE],
  ];
  it.each([
    ...notPlainText.flatMap(([name, source, metadata]) =>
      (['ICU', 'STRING'] as const).map(
        (format) => [name, source, metadata, format] as const
      )
    ),
    ['text with braces', 'Press {Enter}', TREE, 'ICU'] as const,
    ['text with a tag', '<b>Hi</b>', TREE, 'ICU'] as const,
    ['text with a doubled apostrophe', "It''s", TREE, 'ICU'] as const,
  ])('is undefined for %s as %s', (_name, source, metadata, format) => {
    expect(
      getLegacyPlainTextHash(treeHash(source), source, metadata, format)
    ).toBeUndefined();
  });

  it.each(['ICU', 'STRING'] as const)(
    'is undefined when the hash is not the hash of the source and options (%s)',
    (format) => {
      expect(
        getLegacyPlainTextHash('0123456789abcdef', 'Save', TREE, format)
      ).toBeUndefined();
      expect(
        getLegacyPlainTextHash(
          treeHash('Save', { context: 'button' }),
          'Save',
          TREE,
          format
        )
      ).toBeUndefined();
    }
  );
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
      { fr: { [icuHash('Save')]: 'Enregistrer' } },
      ['fr'],
      noEdits,
      false
    );
    expect(migration.matches).toEqual({
      [treeHash('Save')]: {
        kind: 'plain-text',
        legacyKeys: [{ legacyHash: icuHash('Save'), legacyFormat: 'ICU' }],
      },
    });
    expect(migration.locales.fr).toEqual({
      translations: { [treeHash('Save')]: 'Enregistrer' },
      missing: [],
      rejected: [],
      uncarriedEdits: [],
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
        fr: Object.fromEntries(
          legacyKeys.map((key, index) => [key, `Enregistrer ${index}`])
        ),
      },
      ['fr'],
      noEdits,
      false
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
        fr: { [legacyHash]: "Enregistrer l''ébauche '{'brouillon'}'" },
      },
      ['fr'],
      noEdits,
      false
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
      { fr: { [icuHash('Save')]: value } },
      ['fr'],
      noEdits,
      false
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
    ['is empty', '', 'empty'],
  ])('leaves out a legacy translation that %s', (_name, value, reason) => {
    const current = treeCatalog([{ source: 'Save' }]);
    const migration = migrateCatalog(
      current,
      { fr: { [icuHash('Save')]: value } },
      ['fr'],
      noEdits,
      false
    );
    expect(migration.locales.fr.translations).toEqual({});
    expect(migration.locales.fr.rejected).toEqual([
      { hash: treeHash('Save'), reason: expect.stringContaining(reason) },
    ]);
  });

  it.each([
    [
      'Can I do i18n without {translation} files?',
      "Puis-je faire de l'i18n sans fichiers {translation} ?",
    ],
    ["Write <T> in 'quotes'", "Écrivez <T> entre 'guillemets'"],
  ])(
    'carries the STRING message %j and its translation as text',
    (text, fr) => {
      const current = treeCatalog([{ source: text }]);
      const migration = migrateCatalog(
        current,
        { fr: { [stringHash(text)]: fr } },
        ['fr'],
        noEdits,
        false
      );
      expect(migration.matches).toEqual({
        [treeHash(text)]: {
          kind: 'plain-text',
          legacyKeys: [
            { legacyHash: stringHash(text), legacyFormat: 'STRING' },
          ],
        },
      });
      expect(migration.locales.fr).toEqual({
        translations: { [treeHash(text)]: fr },
        missing: [],
        rejected: [],
        uncarriedEdits: [],
      });
    }
  );

  it.each([
    ['ICU', "l'app"],
    ['STRING', "l''app"],
  ] as const)(
    "reads the legacy translation l''app of a %s message as %j",
    (format, text) => {
      const legacyHash = formatHash(format, 'Open the app');
      const migration = migrateCatalog(
        treeCatalog([{ source: 'Open the app' }]),
        { fr: { [legacyHash]: "Ouvrir l''app" } },
        ['fr'],
        noEdits,
        false
      );
      expect(migration.locales.fr.translations).toEqual({
        [treeHash('Open the app')]: `Ouvrir ${text}`,
      });
    }
  );

  it('leaves out an empty legacy translation of a STRING message', () => {
    const text = 'Press {Enter}';
    const migration = migrateCatalog(
      treeCatalog([{ source: text }]),
      { fr: { [stringHash(text)]: '' } },
      ['fr'],
      noEdits,
      false
    );
    expect(migration.locales.fr).toEqual({
      translations: {},
      missing: [],
      rejected: [
        { hash: treeHash(text), reason: 'the legacy translation is empty' },
      ],
      uncarriedEdits: [],
    });
  });

  it.each(['ICU', 'STRING'] as const)(
    'carries an empty %s translation when the migration keeps empty translations',
    (format) => {
      const migration = migrateCatalog(
        treeCatalog([{ source: 'Home' }]),
        { fr: { [formatHash(format, 'Home')]: '' } },
        ['fr'],
        noEdits,
        true
      );
      expect(migration.locales.fr).toEqual({
        translations: { [treeHash('Home')]: '' },
        missing: [],
        rejected: [],
        uncarriedEdits: [],
      });
    }
  );

  it('takes the ICU translation, else the STRING one, when the legacy source has the text as both', () => {
    const migration = migrateCatalog(
      treeCatalog([{ source: 'Save' }]),
      {
        fr: {
          [icuHash('Save')]: 'Enregistrer',
          [stringHash('Save')]: 'Sauvegarder',
        },
        de: { [stringHash('Save')]: 'Speichern' },
        ja: {},
      },
      ['fr', 'de', 'ja'],
      noEdits,
      false
    );
    expect(migration.matches).toEqual({
      [treeHash('Save')]: {
        kind: 'plain-text',
        legacyKeys: [
          { legacyHash: icuHash('Save'), legacyFormat: 'ICU' },
          { legacyHash: stringHash('Save'), legacyFormat: 'STRING' },
        ],
      },
    });
    expect(migration.locales.fr.translations).toEqual({
      [treeHash('Save')]: 'Enregistrer',
    });
    expect(migration.locales.de.translations).toEqual({
      [treeHash('Save')]: 'Speichern',
    });
    expect(migration.locales.ja.missing).toEqual([treeHash('Save')]);
  });

  it.each([
    ['the STRING edit', [stringHash('Save')], 'Sauver', []],
    [
      'the ICU edit over the STRING edit',
      [icuHash('Save'), stringHash('Save')],
      'Enregistrer',
      [stringHash('Save')],
    ],
  ])(
    'takes %s when the legacy source has the text as ICU and STRING',
    (_name, editedHashes, carried, uncarriedEdits) => {
      const migration = migrateCatalog(
        treeCatalog([{ source: 'Save' }]),
        {
          fr: {
            [icuHash('Save')]: 'Enregistrer',
            [stringHash('Save')]: 'Sauver',
          },
        },
        ['fr'],
        edits('fr', ...editedHashes),
        false
      );
      expect(migration.locales.fr).toEqual({
        translations: { [treeHash('Save')]: carried },
        missing: [],
        rejected: [],
        uncarriedEdits,
      });
    }
  );

  it('takes the legacy translation over the source text a regenerated file holds under the current hash', () => {
    const current = treeCatalog([{ source: 'Save' }]);
    const migration = migrateCatalog(
      current,
      {
        fr: { [icuHash('Save')]: 'Enregistrer', [treeHash('Save')]: 'Save' },
      },
      ['fr'],
      noEdits,
      false
    );
    expect(migration.locales.fr.translations).toEqual({
      [treeHash('Save')]: 'Enregistrer',
    });
  });

  it.each([
    [
      'a translation under the current hash over a legacy one',
      { [treeHash('Save')]: 'Sauvegarder', [icuHash('Save')]: 'Enregistrer' },
      'Sauvegarder',
    ],
    [
      'a STRING translation over the source text a file holds under the ICU key',
      { [icuHash('Save')]: 'Save', [stringHash('Save')]: 'Enregistrer' },
      'Enregistrer',
    ],
    [
      'the source text when no key holds anything else',
      { [icuHash('Save')]: 'Save' },
      'Save',
    ],
  ])('takes %s', (_, fr, carried) => {
    const migration = migrateCatalog(
      treeCatalog([{ source: 'Save' }]),
      { fr },
      ['fr'],
      noEdits,
      false
    );
    expect(migration.locales.fr.translations).toEqual({
      [treeHash('Save')]: carried,
    });
  });

  it('takes a local edit that keeps the source text over another key with other text', () => {
    const migration = migrateCatalog(
      treeCatalog([{ source: 'Teams' }]),
      { fr: { [icuHash('Teams')]: 'Teams', [stringHash('Teams')]: 'Équipes' } },
      ['fr'],
      edits('fr', icuHash('Teams')),
      false
    );
    expect(migration.locales.fr.translations).toEqual({
      [treeHash('Teams')]: 'Teams',
    });
  });

  it.each([
    ['the current hash', treeHash('Save')],
    ['a legacy key', icuHash('Save')],
  ])(
    'reports as missing a message whose only translation is the source text a local file added under %s',
    (_name, hash) => {
      const migration = migrateCatalog(
        treeCatalog([{ source: 'Save' }]),
        { fr: { [hash]: 'Save' } },
        ['fr'],
        new Map([['fr', new Map([[hash, 'added' as LocalEdit]])]]),
        false
      );
      expect(migration.locales.fr).toEqual({
        translations: {},
        missing: [treeHash('Save')],
        rejected: [],
        uncarriedEdits: [],
      });
    }
  );

  it('rejects a legacy translation of a string that is not a string', () => {
    const migration = migrateCatalog(
      treeCatalog([{ source: 'Save' }]),
      { fr: { [stringHash('Save')]: { text: 'Enregistrer' } } },
      ['fr'],
      noEdits,
      false
    );
    expect(migration.locales.fr.rejected).toEqual([
      {
        hash: treeHash('Save'),
        reason: 'the legacy translation of a string is not a string',
      },
    ]);
  });

  it.each([
    [
      'a variable',
      ['Hello, ', ['name'], '!'],
      {},
      'Hello, {name}!',
      'Bonjour, {name} !',
      ['Bonjour, ', ['name'], ' !'],
    ],
    [
      'a plural, with context',
      icuToMessage('{count, plural, one {# file} other {# files}}').tree,
      { context: 'Upload status' },
      '{count, plural, one {# file} other {# files}}',
      '{count, plural, one {# fichier} many {# de fichiers} other {# fichiers}}',
      icuToMessage(
        '{count, plural, one {# fichier} many {# de fichiers} other {# fichiers}}'
      ).tree,
    ],
    [
      'an apostrophe the legacy code did not double',
      [['name'], "'s cart"],
      {},
      "{name}'s cart",
      'Panier de {name}',
      ['Panier de ', ['name']],
    ],
    [
      'a select whose fallback was written last',
      icuToMessage('{flag, select, true {On} other {Off}}').tree,
      {},
      '{flag, select, true {On} other {Off}}',
      '{flag, select, true {Activé} other {Désactivé}}',
      icuToMessage('{flag, select, true {Activé} other {Désactivé}}').tree,
    ],
    [
      'an ordinal in plural-category order',
      icuToMessage(
        '{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}'
      ).tree,
      {},
      '{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}',
      '{n, selectordinal, one {#er} other {#e}}',
      icuToMessage('{n, selectordinal, one {#er} other {#e}}').tree,
    ],
  ])(
    'carries a message with %s from its legacy ICU string as a message tree',
    (_name, tree, options, icu, fr, translation) => {
      const current = treeCatalog([{ source: tree, options }]);
      const legacyHash = icuHash(icu, options);
      const migration = migrateCatalog(
        current,
        { fr: { [legacyHash]: fr } },
        ['fr'],
        noEdits,
        false
      );
      expect(migration.matches).toEqual({
        [treeHash(tree, options)]: {
          kind: 'icu-string',
          legacyHashes: [legacyHash],
        },
      });
      expect(migration.locales.fr.translations).toEqual({
        [treeHash(tree, options)]: translation,
      });
    }
  );

  it('leaves a plain-text message whose legacy ICU string has ICU syntax to translate', () => {
    const migration = migrateCatalog(
      treeCatalog([{ source: 'Press {Enter}' }]),
      { fr: { [icuHash('Press {Enter}')]: 'Appuyez sur {Enter}' } },
      ['fr'],
      noEdits,
      false
    );
    expect(migration.matches).toEqual({});
    expect(migration.unmatched).toEqual([treeHash('Press {Enter}')]);
  });

  const greeting =
    'Hello, {name}! {count, plural, one {# file} other {# files}}';
  it.each([
    ['fr', 'drops the variable', greeting, 'Bonjour !', '"name"'],
    [
      'fr',
      'is not valid ICU',
      greeting,
      'Bonjour, {name',
      'not a valid ICU string',
    ],
    [
      'fr',
      'sets a format',
      'Total: {amount, number, currency}',
      'Total : {amount, number, ::currency/EUR}',
      'which a translation cannot set',
    ],
    [
      'ru',
      'lacks a plural branch its locale needs',
      greeting,
      'Привет, {name}! {count, plural, one {# файл} other {# файлов}}',
      'missing the plural branches',
    ],
  ])(
    'rejects a legacy ICU string translation in %s that %s',
    (locale, _name, icu, value, reason) => {
      const { tree } = icuToMessage(icu);
      const migration = migrateCatalog(
        treeCatalog([{ source: tree }]),
        { [locale]: { [icuHash(icu)]: value } },
        [locale],
        noEdits,
        false
      );
      expect(migration.locales[locale].translations).toEqual({});
      expect(migration.locales[locale].rejected).toEqual([
        { hash: treeHash(tree), reason: expect.stringContaining(reason) },
      ]);
    }
  );

  it('carries the next legacy spelling when the first one is rejected', () => {
    const { tree } = icuToMessage(
      '{count, plural, one {# file} other {# files}}'
    );
    const migration = migrateCatalog(
      treeCatalog([{ source: tree }]),
      {
        de: {
          [icuHash('{count,plural,one{# file} other{# files}}')]: 'Dateien',
          [icuHash('{count, plural, one {# file} other {# files}}')]:
            '{count, plural, one {# Datei} other {# Dateien}}',
        },
      },
      ['de'],
      noEdits,
      false
    );
    expect(migration.locales.de.rejected).toEqual([]);
    expect(migration.locales.de.translations).toEqual({
      [treeHash(tree)]: icuToMessage(
        '{count, plural, one {# Datei} other {# Dateien}}'
      ).tree,
    });
  });

  it.each([
    [
      'a legacy translation that is rejected',
      { [icuHash(greeting)]: 'Bonjour' },
      ['"name"'],
      false,
    ],
    ['no legacy translation', {}, [], true],
  ])(
    'does not carry the source text gt generate added under the current hash, with %s',
    (_name, legacyFr, reasons, missing) => {
      const { tree } = icuToMessage(greeting);
      const migration = migrateCatalog(
        treeCatalog([{ source: tree }, { source: 'Save' }]),
        {
          fr: {
            ...legacyFr,
            [treeHash(tree)]: tree,
            [icuHash('Save')]: 'Enregistrer',
          },
        },
        ['fr'],
        new Map([['fr', new Map([[treeHash(tree), 'added' as LocalEdit]])]]),
        false
      );
      expect(migration.locales.fr.translations).toEqual({
        [treeHash('Save')]: 'Enregistrer',
      });
      expect(migration.locales.fr.rejected).toEqual(
        reasons.map((reason) => ({
          hash: treeHash(tree),
          reason: expect.stringContaining(reason),
        }))
      );
      expect(migration.locales.fr.missing).toEqual(
        missing ? [treeHash(tree)] : []
      );
      expect(migration.locales.fr.uncarriedEdits).toEqual([]);
    }
  );

  it('carries a local edit of a legacy ICU string translation as a message tree', () => {
    const tree = ['Hello, ', ['name']];
    const legacyHash = icuHash('Hello, {name}');
    const migration = migrateCatalog(
      treeCatalog([{ source: tree }]),
      { fr: { [legacyHash]: 'Salut, {name}' } },
      ['fr'],
      edits('fr', legacyHash),
      false
    );
    expect(migration.locales.fr.translations).toEqual({
      [treeHash(tree)]: ['Salut, ', ['name']],
    });
    expect(migration.locales.fr.uncarriedEdits).toEqual([]);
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
        fr: { [dictionaryHash]: 'Bienvenue, {name}', [jsxHash]: 'Partagé' },
      },
      ['fr'],
      noEdits,
      false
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

  it('keeps a __proto__ hash as an own key', () => {
    const json = '{"__proto__":"Hi"}';
    const migration = migrateCatalog(
      {
        entries: JSON.parse(json),
        metadata: JSON.parse('{"__proto__":{"dataFormat":"ICU"}}'),
      },
      { fr: JSON.parse('{"__proto__":"Salut"}') },
      ['fr'],
      noEdits,
      false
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
      { fr: { [jsxHash]: null } },
      ['fr'],
      noEdits,
      false
    );
    expect(locales.fr).toEqual({
      translations: {},
      missing: [jsxHash],
      rejected: [],
      uncarriedEdits: [],
    });
  });

  it('reports each locale on its own', () => {
    const current = treeCatalog([{ source: 'Save' }, { source: 'Cancel' }]);
    const legacy = {
      fr: {
        [icuHash('Save')]: 'Enregistrer',
        [icuHash('Cancel')]: 'Annuler',
      },
      de: { [icuHash('Save')]: 'Speichern' },
    };
    const { locales } = migrateCatalog(
      current,
      legacy,
      ['fr', 'de', 'ja'],
      noEdits,
      false
    );
    expect(locales.de).toEqual({
      translations: { [treeHash('Save')]: 'Speichern' },
      missing: [treeHash('Cancel')],
      rejected: [],
      uncarriedEdits: [],
    });
    expect(locales.ja).toEqual({
      translations: {},
      missing: [treeHash('Save'), treeHash('Cancel')],
      rejected: [],
      uncarriedEdits: [],
    });
  });

  const pluralTree = icuToMessage(
    '{n, plural, =0 {No files} one {# file} other {# files}}'
  ).tree;
  const pluralHash = treeHash(pluralTree);
  const migratePlural = (
    locale: string,
    translation: unknown,
    edited: ReadonlyMap<string, ReadonlySet<string>>
  ) =>
    migrateCatalog(
      treeCatalog([{ source: pluralTree }, { source: 'Save' }]),
      {
        [locale]: { [pluralHash]: translation, [icuHash('Save')]: 'X' },
      },
      [locale],
      edited,
      false
    ).locales[locale];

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
    'carries an edited %s tree only when the platform would accept it (%#)',
    (locale, icu, carried) => {
      const result = migratePlural(
        locale,
        icuToMessage(icu).tree,
        edits(locale, pluralHash)
      );
      expect(Object.hasOwn(result.translations, pluralHash)).toBe(carried);
      expect(result.translations[treeHash('Save')]).toBe('X');
      expect(result.rejected).toEqual(
        carried
          ? []
          : [
              {
                hash: pluralHash,
                reason: expect.stringContaining(
                  'the local translation does not fit its source'
                ),
              },
            ]
      );
    }
  );

  it.each([
    ['from the platform', noEdits, true],
    ['from a local file', edits('fr', pluralHash), false],
  ])(
    'checks a fr tree that lacks `many` only when it comes %s',
    (_name, edited, carried) => {
      const lacksMany = icuToMessage(
        '{n, plural, =0 {Aucun} one {# fichier} other {# fichiers}}'
      ).tree;
      const result = migratePlural('fr', lacksMany, edited);
      expect(Object.hasOwn(result.translations, pluralHash)).toBe(carried);
      expect(result.rejected).toHaveLength(carried ? 0 : 1);
    }
  );

  it.each([
    [5, 'ICU'],
    [['x'], 'ICU'],
    [5, 'STRING'],
    [['x'], 'STRING'],
  ] as const)(
    'rejects a local translation %j of a plain-text %s message and carries the rest',
    (value, format) => {
      const save = formatHash(format, 'Save');
      const cancel = formatHash(format, 'Cancel');
      const current = treeCatalog([{ source: 'Save' }, { source: 'Cancel' }]);
      const { locales } = migrateCatalog(
        current,
        { fr: { [save]: value, [cancel]: 'Annuler' } },
        ['fr'],
        edits('fr', save),
        false
      );
      expect(locales.fr).toEqual({
        translations: { [treeHash('Cancel')]: 'Annuler' },
        missing: [],
        rejected: [
          {
            hash: treeHash('Save'),
            reason: 'the local translation of a string is not a string',
          },
        ],
        uncarriedEdits: [],
      });
    }
  );

  it('rejects a local translation of an ICU string that is not a string', () => {
    const hash = icuHash('Hi');
    const { locales } = migrateCatalog(
      {
        entries: { [hash]: 'Hi' },
        metadata: { [hash]: { dataFormat: 'ICU' } },
      },
      { fr: { [hash]: { a: 1 } } },
      ['fr'],
      edits('fr', hash),
      false
    );
    expect(locales.fr.rejected).toEqual([
      { hash, reason: 'the local translation of a string is not a string' },
    ]);
  });

  it('rejects an empty local translation of a message tree whose hash did not change', () => {
    const hash = treeHash('Save');
    const { locales } = migrateCatalog(
      treeCatalog([{ source: 'Save' }]),
      { fr: { [hash]: '' } },
      ['fr'],
      edits('fr', hash),
      false
    );
    expect(locales.fr).toEqual({
      translations: {},
      missing: [],
      rejected: [{ hash, reason: 'the local translation is empty' }],
      uncarriedEdits: [],
    });
  });

  it('checks a local translation with the canonical code of an aliased locale', () => {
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
        { french: { [hash]: lacksMany } },
        ['french'],
        edits('french', hash),
        false
      );
    } finally {
      configureCustomMapping(undefined);
    }
    expect(migration.locales.french.rejected).toEqual([
      { hash, reason: expect.stringContaining('many') },
    ]);
  });

  it('rejects a local translation it cannot check instead of failing', () => {
    const source = [
      ['count', 'plural', { one: [0, ' file'], other: [0, ' files'] }],
    ];
    const hash = treeHash(source);
    const migration = migrateCatalog(
      treeCatalog([{ source }]),
      { 'not a locale': { [hash]: source } },
      ['not a locale'],
      edits('not a locale', hash),
      false
    );
    expect(migration.locales['not a locale'].rejected).toEqual([
      {
        hash,
        reason: expect.stringContaining(
          'the local translation does not fit its source'
        ),
      },
    ]);
  });
});

describe('migrateCatalog on <T>', () => {
  const JSX: CatalogEntryMetadata = { dataFormat: 'JSX' };
  const jsxHash = (source: unknown) =>
    hashSource({ source: source as JsxChildren, dataFormat: 'JSX' });
  const migrateJsx = (current: unknown, legacy: unknown, fr: unknown) => {
    const hash = jsxHash(current);
    const legacyHash = jsxHash(legacy);
    return {
      hash,
      legacyHash,
      migration: migrateCatalog(
        { entries: { [hash]: current }, metadata: { [hash]: JSX } },
        { fr: { [legacyHash]: fr } },
        ['fr'],
        noEdits,
        false
      ),
    };
  };
  const branches = (t: string) => ({
    t: t === 'b' ? 'Branch' : 'Select',
    i: 1,
    d: {
      t,
      b: {
        MONTH: ['/ ', { i: 2, ...(t === 'b' && { k: '_gt_value_2' }), v: 'v' }],
      },
    },
  });

  it('carries a <Branch> to the <Select> that replaced it', () => {
    const { hash, legacyHash, migration } = migrateJsx(
      branches('s'),
      branches('b'),
      branches('b')
    );
    expect(migration.matches).toEqual({ [hash]: { kind: 'jsx', legacyHash } });
    expect(migration.locales.fr.translations).toEqual({
      [hash]: branches('s'),
    });
  });

  it('carries a <T> whose legacy entry only a translation holds, binding it to the legacy names of the source', () => {
    const current = ['Hi ', { i: 1, v: 'v' }];
    const hash = jsxHash(current);
    const legacyHash = jsxHash(['Hi ', { i: 1, k: '_gt_value_1', v: 'v' }]);
    const migration = migrateCatalog(
      { entries: { [hash]: current }, metadata: { [hash]: JSX } },
      {
        fr: { [legacyHash]: ['Salut ', { i: 1, k: '_gt_value_1', v: 'v' }] },
      },
      ['fr'],
      noEdits,
      false
    );
    expect(migration.locales.fr.translations).toEqual({
      [hash]: ['Salut ', { i: 1, v: 'v' }],
    });
  });

  it('carries a <T> from the legacy hash in one locale and the current hash in another', () => {
    const current = ['Hi ', { i: 1, v: 'v' }];
    const hash = jsxHash(current);
    const legacyHash = jsxHash(['Hi ', { i: 1, k: '_gt_value_1', v: 'v' }]);
    const migration = migrateCatalog(
      { entries: { [hash]: current }, metadata: { [hash]: JSX } },
      {
        fr: { [legacyHash]: ['Salut ', { i: 1, k: '_gt_value_1', v: 'v' }] },
        de: { [hash]: ['Hallo ', { i: 1, v: 'v' }] },
      },
      ['fr', 'de'],
      noEdits,
      false
    );
    expect(migration.locales.fr.translations).toEqual({
      [hash]: ['Salut ', { i: 1, v: 'v' }],
    });
    expect(migration.locales.de.translations).toEqual({
      [hash]: ['Hallo ', { i: 1, v: 'v' }],
    });
  });

  it('rejects a legacy translation whose variable name does not match its id', () => {
    const { hash, migration } = migrateJsx(
      ['Hi ', { i: 1, v: 'v' }],
      ['Hi ', { i: 1, k: '_gt_value_1', v: 'v' }],
      ['Salut ', { i: 1, k: '_gt_value_2', v: 'v' }]
    );
    expect(migration.locales.fr).toEqual({
      translations: {},
      missing: [],
      rejected: [
        {
          hash,
          reason:
            'the legacy translation has a variable or a branch that does not fit its source',
        },
      ],
      uncarriedEdits: [],
    });
  });

  it('binds each variable of a legacy translation to the source by its name, then its id', () => {
    const current = [
      'Promo code ',
      { i: 1, k: 'code', v: 'v' },
      ' saves you ',
      { i: 2, v: 'c' },
    ];
    const { hash, migration } = migrateJsx(
      current,
      [
        'Promo code ',
        { i: 1, k: 'code', v: 'v' },
        ' saves you ',
        { i: 2, k: '_gt_cost_2', v: 'c' },
      ],
      [{ i: 2, v: 'c' }, ' de remise avec le code ', { k: 'code' }]
    );
    expect(migration.locales.fr.translations).toEqual({
      [hash]: [current[3], ' de remise avec le code ', current[1]],
    });
  });

  it.each([
    ['by name', true],
    ['by an id another branch also has', false],
  ])('binds a variable of a branch %s', (_name, named) => {
    const plural = (one: object, other: object) => ({
      t: 'Plural',
      i: 1,
      d: { t: 'p', b: { one: ['Save ', one], other: ['Save ', other] } },
    });
    const variable = (v: string, named: boolean) => ({
      i: 2,
      ...(named && { k: v === 'c' ? '_gt_cost_2' : '_gt_n_2' }),
      v,
    });
    const { hash, migration } = migrateJsx(
      plural(variable('c', false), variable('n', false)),
      plural(variable('c', true), variable('n', true)),
      plural(
        named ? { k: '_gt_cost_2' } : { i: 2, v: 'c' },
        named ? { k: '_gt_n_2' } : { i: 2, v: 'n' }
      )
    );
    expect(migration.locales.fr.translations).toEqual({
      [hash]: plural(variable('c', false), variable('n', false)),
    });
  });

  it('binds a name two variables share by their ids', () => {
    const current = [
      { t: 'p', i: 1, c: ['Hi ', { i: 2, k: 'name', v: 'v' }] },
      {
        t: 'p',
        i: 3,
        c: ['Bye ', { i: 4, k: 'name', v: 'v' }, { i: 5, v: 'n' }],
      },
    ];
    const legacy = structuredClone(current);
    legacy[1]!.c[2] = { i: 5, k: '_gt_n_5', v: 'n' };
    const { hash, migration } = migrateJsx(current, legacy, [
      { t: 'p', i: 1, c: ['Salut ', { i: 2, k: 'name', v: 'v' }] },
      {
        t: 'p',
        i: 3,
        c: [
          'Au revoir ',
          { i: 4, k: 'name', v: 'v' },
          { i: 5, k: '_gt_n_5', v: 'n' },
        ],
      },
    ]);
    expect(migration.locales.fr.translations[hash]).toEqual([
      { t: 'p', i: 1, c: ['Salut ', current[0]!.c[1]] },
      { t: 'p', i: 3, c: ['Au revoir ', current[1]!.c[1], current[1]!.c[2]] },
    ]);
  });

  it('binds a variable by its name and id together when each alone stands for two', () => {
    const item = { i: 2, k: 'item', v: 'v' };
    const plural = (other: unknown[]) => ({
      t: 'Plural',
      i: 1,
      d: { t: 'p', b: { one: ['One ', item], other } },
    });
    const current = plural([
      { i: 2, v: 'n' },
      ' ',
      { i: 3, k: 'item', v: 'v' },
    ]);
    const { hash, migration } = migrateJsx(
      current,
      plural([
        { i: 2, k: '_gt_n_2', v: 'n' },
        ' ',
        { i: 3, k: 'item', v: 'v' },
      ]),
      plural([{ i: 2, k: '_gt_n_2', v: 'n' }, ' ', { i: 3, k: 'item', v: 'v' }])
    );
    expect(migration.locales.fr.translations).toEqual({ [hash]: current });
  });

  type Plural = { d: { b: Record<string, unknown[]> } };
  // As renderTranslatedChildren does: the translation picks its branch for n, pairs it with the source branch of that key or `other`, and reads each variable by id from that branch.
  const renderPlural = (
    [translation]: unknown[],
    [source]: unknown[],
    values: Record<string, Record<number, string>>,
    n: number
  ) => {
    const { b } = (translation as Plural).d;
    const key = getPluralForm(n, Object.keys(b), ['fr']);
    const sourceKey = Object.hasOwn((source as Plural).d.b, key)
      ? key
      : 'other';
    return b[key]!.map((child) =>
      typeof child === 'string'
        ? child
        : values[sourceKey]![(child as { i: number }).i]
    ).join('');
  };
  const pluralOf = (b: Record<string, unknown>, c?: unknown) => [
    { t: 'Plural', i: 1, d: { t: 'p', b }, ...(c !== undefined && { c }) },
    ' ',
    { i: 4, v: 'n' },
  ];
  const legacyPluralOf = (b: Record<string, unknown>, c?: unknown) => [
    ...pluralOf(b, c).slice(0, 2),
    { i: 4, k: '_gt_n_4', v: 'n' },
  ];

  it('pairs a translated branch with the source branch the legacy renderer selected for each count', () => {
    const item = { i: 2, k: 'item', v: 'v' };
    const source = { one: [item, ' in total'], other: [item, ' in all'] };
    const { hash, migration } = migrateJsx(
      pluralOf(source),
      legacyPluralOf(source),
      legacyPluralOf({ other: [{ k: 'item' }, ' au total'] })
    );
    const carried = migration.locales.fr.translations[hash] as unknown[];
    const values = { one: { 2: 'A' }, other: { 2: 'B' } };
    expect(
      [1, 5].map((n) => renderPlural(carried, pluralOf(source), values, n))
    ).toEqual(['A au total', 'B au total']);
  });

  it('binds a name-only variable to the one variable of that name in its own branch', () => {
    const source = {
      one: [{ i: 2, k: 'item', v: 'v' }],
      other: [{ i: 2, v: 'n' }, ' ', { i: 3, k: 'item', v: 'v' }],
    };
    const { hash, migration } = migrateJsx(
      pluralOf(source),
      legacyPluralOf({
        ...source,
        other: [{ i: 2, k: '_gt_n_2', v: 'n' }, ' ', source.other[2]],
      }),
      legacyPluralOf({
        one: ['un ', { k: 'item' }],
        other: [{ k: '_gt_n_2' }, ' ', { k: 'item' }],
      })
    );
    expect(migration.locales.fr.translations).toEqual({
      [hash]: pluralOf({
        one: ['un ', source.one[0]],
        other: [source.other[0], ' ', source.other[2]],
      }),
    });
  });

  it.each([
    [
      'the canonical code of an aliased locale',
      'russian',
      { russian: { code: 'ru' } },
    ],
    ['a locale with no valid tag', 'not a locale', undefined],
  ])('carries a plural with %s', (_name, locale, mapping) => {
    const source = { one: ['One'], other: ['Many'] };
    const ru = {
      one: ['Один'],
      few: ['Несколько'],
      many: ['Много'],
      other: ['Сколько-то'],
    };
    const hash = jsxHash(pluralOf(source));
    configureCustomMapping(mapping);
    let migration: ReturnType<typeof migrateCatalog>;
    try {
      migration = migrateCatalog(
        { entries: { [hash]: pluralOf(source) }, metadata: { [hash]: JSX } },
        { [locale]: { [jsxHash(legacyPluralOf(source))]: legacyPluralOf(ru) } },
        [locale],
        noEdits,
        false
      );
    } finally {
      configureCustomMapping(undefined);
    }
    if (mapping) {
      expect(migration.locales[locale].translations).toEqual({
        [hash]: pluralOf(ru),
      });
    } else {
      expect(migration.locales[locale].rejected).toEqual([
        { hash, reason: expect.stringContaining('does not fit its source') },
      ]);
    }
  });

  it('maps the legacy singular and plural keys to the categories the legacy selector picked them for', () => {
    const source = { one: ['One'], other: ['Many'] };
    const { hash, migration } = migrateJsx(
      pluralOf(source),
      legacyPluralOf(source),
      legacyPluralOf({ singular: ['Un'], plural: ['Plusieurs'] })
    );
    const carried = migration.locales.fr.translations[hash] as unknown[];
    expect(carried).toEqual(pluralOf({ one: ['Un'], other: ['Plusieurs'] }));
    expect(
      [0, 1, 1.5, 2, 1_000_000].map((n) =>
        renderPlural(carried, pluralOf(source), {}, n)
      )
    ).toEqual(['Un', 'Un', 'Un', 'Plusieurs', 'Plusieurs']);
  });

  it.each([
    [
      'a legacy zero branch to =0, which the legacy selector picked for 0 alone',
      { one: ['un'], zero: ['aucun'], other: ['des'] },
      { one: ['un'], '=0': ['aucun'], other: ['des'] },
    ],
    [
      'the fallback of a plural to its other branch',
      { one: ['un'] },
      { one: ['un'], other: ['des'] },
      ['des'],
    ],
  ])('carries %s', (_name, legacyBranches, branches, c?: unknown) => {
    const source = { one: ['One'], other: ['Many'] };
    const { hash, migration } = migrateJsx(
      pluralOf(source),
      legacyPluralOf(source),
      legacyPluralOf(legacyBranches, c)
    );
    expect(migration.locales.fr.translations).toEqual({
      [hash]: pluralOf(branches),
    });
  });

  const selectOf = (t: 'b' | 's', b: object, c?: string) => [
    {
      t: t === 'b' ? 'Branch' : 'Select',
      i: 1,
      d: { t, b },
      ...(c !== undefined && { c }),
    },
    ' ',
    { i: 4, ...(t === 'b' && { k: '_gt_n_4' }), v: 'n' },
  ];

  it('moves the fallback of a <Branch> to the other branch of its <Select>', () => {
    const source = { open: 'Open', closed: 'Closed' };
    const { hash, migration } = migrateJsx(
      selectOf('s', source),
      selectOf('b', source),
      selectOf('b', { open: 'Ouvert' }, 'Fermé')
    );
    expect(migration.locales.fr.translations).toEqual({
      [hash]: selectOf('s', { open: 'Ouvert', other: 'Fermé' }),
    });
  });

  it.each([
    [
      'a <Branch> whose other branch and fallback differ',
      selectOf('s', { open: 'Open' }),
      selectOf('b', { open: 'Open' }),
      selectOf('b', { open: 'Ouvert', other: 'Autre' }, 'Fermé'),
    ],
    [
      'a plural whose legacy source branch for 0 the current renderer never pairs in the locale',
      pluralOf({
        zero: [{ i: 2, k: 'item', v: 'v' }],
        other: [{ i: 2, k: 'item', v: 'v' }, 's'],
      }),
      legacyPluralOf({
        zero: [{ i: 2, k: 'item', v: 'v' }],
        other: [{ i: 2, k: 'item', v: 'v' }, 's'],
      }),
      legacyPluralOf({ other: [{ k: 'item' }] }),
    ],
  ])('rejects %s', (_name, current, legacy, fr) => {
    const { hash, migration } = migrateJsx(current, legacy, fr);
    expect(migration.locales.fr.translations).toEqual({});
    expect(migration.locales.fr.rejected).toEqual([
      {
        hash,
        reason: expect.any(String),
      },
    ]);
  });

  it('keeps a name the author chose that starts with _gt_', () => {
    const current = [
      { i: 1, k: '_gt_user', v: 'v' },
      ' has ',
      { i: 2, v: 'n' },
    ];
    const { hash, legacyHash, migration } = migrateJsx(
      current,
      [
        { i: 1, k: '_gt_user', v: 'v' },
        ' has ',
        { i: 2, k: '_gt_n_2', v: 'n' },
      ],
      [{ i: 1, k: '_gt_user', v: 'v' }, ' a ', { i: 2, k: '_gt_n_2', v: 'n' }]
    );
    expect(migration.matches).toEqual({ [hash]: { kind: 'jsx', legacyHash } });
    expect(migration.locales.fr.translations).toEqual({
      [hash]: [current[0], ' a ', current[2]],
    });
  });

  it.each([
    [
      'a variable type the legacy CLI did not have',
      ['Item ', { i: 1, v: '#' }],
    ],
    ['no unnamed variable or <Select>', ['Hi ', { i: 1, k: 'name', v: 'v' }]],
  ])('leaves a <T> with %s to translate', (_name, source) => {
    const migration = migrateCatalog(
      {
        entries: { [jsxHash(source)]: source },
        metadata: { [jsxHash(source)]: JSX },
      },
      {},
      [],
      noEdits,
      false
    );
    expect(migration.unmatched).toEqual([jsxHash(source)]);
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

  const jsxFile = path.join(projectDir, 'Jsx.tsx');
  fs.writeFileSync(
    jsxFile,
    `import { T, Var, Num, Currency, DateTime, Plural, Select } from 'gt-next';

export function Jsx({ name, count, total, date, code, amount, status }: any) {
  return (
    <>
      <T>
        Hi <Var>{name}</Var>, <b>welcome back</b>! Check out{' '}
        <a>
          today's <em>deals</em>
        </a>
        .
      </T>
      <T>
        Your cart has <Num>{count}</Num> items totaling{' '}
        <Currency>{total}</Currency>.
      </T>
      <T>
        <Plural n={count} one={<>You have <Num>{count}</Num> item in your cart.</>}>
          <>You have <Num>{count}</Num> items in your cart.</>
        </Plural>
      </T>
      <T>
        Estimated delivery: <DateTime>{date}</DateTime>
      </T>
      <T>
        Promo code <Var name="code">{code}</Var> saves you{' '}
        <Currency>{amount}</Currency> on this order.
      </T>
      {/* Its fallback is now the other branch, so it is translated again */}
      <T>
        <Select
          value={status}
          pending={<p>Your order is <strong>pending</strong>.</p>}
          shipped={<p>Your order has <strong>shipped</strong>!</p>}
        >
          <p>We are checking the status of your order.</p>
        </Select>
      </T>
    </>
  );
}
`
  );

  async function extractCurrentCatalog(
    files = [appFile]
  ): Promise<CurrentCatalog> {
    vi.mocked(matchFiles).mockReturnValue(files);
    const errors: string[] = [];
    const inline = await createInlineUpdates(
      Libraries.GT_NEXT,
      false,
      undefined,
      {} as GTParsingFlags,
      { conditionNames: [] },
      [],
      undefined,
      undefined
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

  it('moves each plain-text message and message with variables to the hash the legacy CLI gave it', async () => {
    const current = await extractCurrentCatalog();
    const migration = migrateCatalog(
      current,
      { fr: legacyFr, de: legacyDe },
      ['fr', 'de'],
      noEdits,
      false
    );

    const expected = Object.fromEntries(
      legacyPlainText.map(([text, options, legacyHash]) => [
        treeHash(text, options),
        {
          kind: 'plain-text',
          legacyKeys: [{ legacyHash, legacyFormat: 'ICU' }],
        },
      ])
    );
    const itemsHash = treeHash(
      icuToMessage('{count, plural, one {# item} other {# items}}').tree
    );
    const legacyIcuStrings: [string, string][] = [
      [treeHash(['Order #', ['orderId']]), '434a14a0bd17690c'],
      [itemsHash, 'f5683e647a65e15c'],
    ];
    for (const [hash, legacyHash] of legacyIcuStrings) {
      expected[hash] = {
        kind: 'icu-string',
        legacyHashes: [legacyHash],
      };
    }
    for (const hash of dictionaryHashes) expected[hash] = { kind: 'same-hash' };
    expect(migration.matches).toEqual(expected);

    expect(migration.unmatched).toHaveLength(3);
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
      // French plurals need a `many` branch that the legacy translations lack.
      const rejected = locale === 'fr' ? [itemsHash] : [];
      expect(result.rejected).toEqual(
        rejected.map((hash) => ({
          hash,
          reason: expect.stringContaining('many'),
        }))
      );
      expect(result.missing).toEqual([]);
      for (const [text, options, legacyHash] of legacyPlainText) {
        const value = (legacy as Record<string, string>)[legacyHash];
        expect(result.translations[treeHash(text, options)]).toBe(
          icuToMessage(value).tree
        );
      }
      for (const [hash, legacyHash] of legacyIcuStrings) {
        expect(result.translations[hash]).toEqual(
          rejected.includes(hash)
            ? undefined
            : icuToMessage((legacy as Record<string, string>)[legacyHash]).tree
        );
      }
      for (const hash of dictionaryHashes) {
        expect(result.translations[hash]).toBe(
          (legacy as Record<string, unknown>)[hash]
        );
      }
    }
  });

  it('moves each <T> with unnamed variables to the hash the legacy CLI gave it', async () => {
    const current = await extractCurrentCatalog([jsxFile]);
    const migration = migrateCatalog(
      current,
      { fr: legacyFr },
      ['fr'],
      noEdits,
      false
    );
    const legacyJsxHashes = [
      '95740571c1dcbdd5', // Hi <Var>
      'b0717a26ba687fd1', // <Num> and <Currency>
      '7a94e62ddf761bf9', // <Plural> with a <Num> in each branch
      '03ac2a0cebc8841a', // <DateTime>
      'a8da5a187a382177', // a named <Var> and an unnamed <Currency>
    ];
    const matches = Object.entries(migration.matches).filter(
      ([, match]) => match.kind !== 'same-hash'
    );
    expect(matches.map(([, match]) => match)).toEqual(
      legacyJsxHashes.map((legacyHash) => ({ kind: 'jsx', legacyHash }))
    );
    // The <Select> fallback was the <Branch> children, now its other branch.
    expect(migration.unmatched).toHaveLength(1);

    const result = migration.locales.fr;
    expect(result.rejected).toEqual([]);
    expect(result.missing).toEqual([]);
    for (const [hash, match] of matches) {
      const legacyHash = (match as { legacyHash: string }).legacyHash;
      const unnamed = JSON.stringify(
        (legacyFr as Record<string, unknown>)[legacyHash]
      ).replace(/"k":"_gt_[a-z]+_\d+",/g, '');
      expect(result.translations[hash]).toEqual(JSON.parse(unnamed));
    }
  });

  it('carries every message of a locale whose messages all match', async () => {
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
      { fr: legacyFr },
      ['fr'],
      noEdits,
      false
    );
    expect(migration.unmatched).toEqual([]);
    expect(Object.keys(migration.locales.fr.translations)).toHaveLength(
      Object.keys(current.entries).length
    );
  });
});
