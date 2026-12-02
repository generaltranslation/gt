import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashSource } from 'generaltranslation/id';
import { setWritableConditionStore } from '../../condition-store/singleton-operations';
import { I18nCache } from '../../i18n-cache/I18nCache';
import { setI18nCache } from '../../i18n-cache/singleton-operations';
import { initializeI18nConfig } from '../../i18n-config/singleton-operations';
import { followConditionStore } from '../../condition-store/currentConditions';
import { msg as stringMsg } from '../../string/msg';
import {
  isMsg,
  m as globalM,
  mFallback,
  msg,
  t as globalT,
  type Msg,
} from '../../index';
import { createMessages, getMessages } from '../../internal';
import { buildMessage } from '../buildMessage';
import { getGT } from '../gt';
import { date, num, part, plural, select } from '../placeholders';
import { n } from '../placeholders';

// Counts the hashes, which are a SHA-256 each, without changing them.
vi.mock('generaltranslation/id', async (importOriginal) => {
  const id = await importOriginal<typeof import('generaltranslation/id')>();
  return { ...id, hashSource: vi.fn(id.hashSource) };
});

type TestGlobal = typeof globalThis & { __generaltranslation?: unknown };

function keyOf(strings: TemplateStringsArray, ...holes: unknown[]) {
  return hashSource({
    source: buildMessage(strings, holes).tree,
    dataFormat: 'MESSAGE_TREE',
  });
}

function setup(
  fr: Record<string, unknown> = {},
  locale = 'fr',
  getEnableI18n = () => true
) {
  initializeI18nConfig({ defaultLocale: 'en', locales: ['en', 'fr'] });
  setI18nCache(
    new I18nCache({
      loadTranslations: vi.fn(async (requested: string) =>
        requested === 'fr' ? fr : {}
      ),
    })
  );
  setWritableConditionStore({
    getLocale: () => locale,
    getEnableI18n,
  });
  followConditionStore();
  return getMessages({ locale, enableI18n: true });
}

const name = 'Ada';

describe('msg', () => {
  let warn: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    Reflect.deleteProperty(globalThis as TestGlobal, '__generaltranslation');
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    error = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
    error.mockRestore();
    vi.unstubAllEnvs();
    Reflect.deleteProperty(globalThis as TestGlobal, '__generaltranslation');
  });

  it('returns literal strings and templates without values unchanged', () => {
    const save: 'Save' = msg('Save');
    expect(save).toBe('Save');
    expect(msg`Save`).toBe('Save');
  });

  it('translates a plain string as literal text with the hash of t', async () => {
    const m = await setup({ [keyOf`Save`]: 'Enregistrer' });
    const t = await getGT({ locale: 'fr', enableI18n: true });
    expect(m(msg('Save'))).toBe('Enregistrer');
    expect(t`Save`).toBe('Enregistrer');
  });

  it('keeps { # and quotes in a plain string as text', async () => {
    const text = "It's {name} #1";
    const m = await setup({ [keyOf`It's {name} #1`]: "C'est {name} n°1" });
    expect(m(text)).toBe("C'est {name} n°1");
    expect(mFallback(text)).toBe(text);
    expect(m('')).toBe('');
  });

  it('hashes a plain string once, however often it renders', async () => {
    const m = await setup({
      [keyOf`Rendered again and again`]: 'Encore et encore',
      [hashSource({
        source: 'Rendered again and again',
        dataFormat: 'MESSAGE_TREE',
        context: 'button',
      })]: 'Bouton',
    });
    vi.mocked(hashSource).mockClear();

    for (let render = 0; render < 3; render++) {
      expect(m(msg('Rendered again and again'))).toBe('Encore et encore');
    }

    expect(hashSource).toHaveBeenCalledOnce();
    // The same text under an option has another key, and is not read as this one.
    expect(m(msg({ context: 'button' })`Rendered again and again`)).toBe(
      'Bouton'
    );
  });

  it('keeps the hashes of 5,000 strings, then starts again', async () => {
    const m = await setup();
    // One more string than it keeps, however many it held before.
    for (let i = 0; i <= 5000; i++) m(`Text made at runtime ${i}`);
    vi.mocked(hashSource).mockClear();

    m('Text made at runtime 0');

    expect(hashSource).toHaveBeenCalledOnce();
  });

  it('keeps no hash of a text too long to be a label', async () => {
    const m = await setup();
    const paragraph = 'A paragraph made at runtime. '.repeat(20);
    m(paragraph);
    vi.mocked(hashSource).mockClear();

    m(paragraph);

    expect(hashSource).toHaveBeenCalledOnce();
  });

  it('hashes nothing where the source is what renders', async () => {
    let enableI18n = true;
    // In the default locale the cache gives a message back as its own entry.
    const boundM = await setup({}, 'en', () => enableI18n);
    const t = await getGT({ locale: 'en', enableI18n: true });
    vi.mocked(hashSource).mockClear();
    expect(globalM('Rendered in the default locale')).toBe(
      'Rendered in the default locale'
    );
    expect(boundM('Rendered by a bound m')).toBe('Rendered by a bound m');
    for (let render = 0; render < 2; render++) {
      expect(
        t`${plural({ count: 2 }, { one: 'One file', other: 'Files' })}`
      ).toBe('Files');
    }
    expect(hashSource).not.toHaveBeenCalled();
    expect(globalM(msg({ maxChars: 4 })`abcdef`)).toBe('abc…');

    await setup({ [keyOf`Save`]: 'Enregistrer' }, 'fr', () => enableI18n);
    enableI18n = false;
    vi.mocked(hashSource).mockClear();
    expect(globalM('Rendered with i18n off')).toBe('Rendered with i18n off');
    expect(hashSource).not.toHaveBeenCalled();

    // A lookup of its own can hold entries in the default locale, so it is still asked.
    const m = createMessages({
      getLocale: () => 'en',
      lookupTranslation: () => 'From the lookup',
    });
    expect(m('Rendered in the default locale')).toBe('From the lookup');
  });

  it('keeps a t and an m bound to the default locale when GT is set up again with another', async () => {
    const boundM = await setup({}, 'en');
    const boundT = await getGT({ locale: 'en', enableI18n: true });
    // Set up again: French is the default now, and English has a catalog.
    initializeI18nConfig({ defaultLocale: 'fr', locales: ['fr', 'en'] });
    setI18nCache(
      new I18nCache({
        loadTranslations: async (locale: string) =>
          locale === 'en' ? { [keyOf`Save`]: 'Save changes' } : {},
      })
    );
    const laterM = await getMessages({ locale: 'en', enableI18n: true });
    vi.mocked(hashSource).mockClear();

    expect(boundT`Save`).toBe('Save');
    expect(boundM('Save')).toBe('Save');
    expect(boundT`${num(1234.5)}`).toBe('1,234.5');
    expect(hashSource).not.toHaveBeenCalled();
    expect(laterM('Save')).toBe('Save changes');
  });

  it('hashes a template once, in the first locale that looks it up', async () => {
    // One template, so every call is the same call site.
    const cold = () => globalT`Cold in the default locale`;
    await setup({}, 'en');
    vi.mocked(hashSource).mockClear();
    expect(cold()).toBe('Cold in the default locale');
    expect(hashSource).not.toHaveBeenCalled();

    await setup({ [keyOf`Cold in the default locale`]: 'Froid' });
    vi.mocked(hashSource).mockClear();
    for (let render = 0; render < 3; render++) expect(cold()).toBe('Froid');
    expect(hashSource).toHaveBeenCalledOnce();
  });

  it('hashes a template with a helper, and a msg made on every render, once at their call sites', async () => {
    const files = (count: number) =>
      globalT`${plural({ count }, { one: part`${n} file`, other: part`${n} files` })}`;
    const greeting = (who: string) => msg`Hello, ${{ who }}!`;
    await setup({
      [keyOf`${plural({ count: 1 }, { one: part`${n} file`, other: part`${n} files` })}`]:
        [
          [
            'count',
            'plural',
            { one: [0, ' fichier'], other: [0, ' fichiers'] },
          ],
        ],
    });
    vi.mocked(hashSource).mockClear();

    expect([1, 2, 21].map(files)).toEqual([
      '1 fichier',
      '2 fichiers',
      '21 fichiers',
    ]);
    expect(hashSource).toHaveBeenCalledOnce();

    const first = greeting('Ada') as Msg;
    expect((greeting('Grace') as Msg).$_hash).toBe(first.$_hash);
    expect(first.$_hash).toBe(keyOf`Hello, ${{ who: 'Ada' }}!`);
    // keyOf hashes once itself.
    expect(hashSource).toHaveBeenCalledTimes(3);
  });

  it('gives every msg from a call site a tree and formats of its own', async () => {
    const price = (amount: number) =>
      msg`Total: ${num({ amount }, { style: 'currency', currency: 'USD' })}` as Msg;
    const files = (count: number) =>
      msg`${plural({ count }, { one: part`${n} file`, other: part`${n} files` })}` as Msg;
    const m = await setup({}, 'en');
    const first = price(1);
    const hash = first.$_hash;

    (first.tree as unknown[])[0] = 'Refund: ';
    (first.formats.amount as { currency: string }).currency = 'EUR';
    const branches = (files(1).tree as unknown[][])[0][2] as Record<
      string,
      unknown[]
    >;
    branches.one.push('!');
    expect(m(first)).toBe('Refund: €1.00');

    const next = price(2);
    expect(next.$_hash).toBe(hash);
    expect(m(next)).toBe('Total: $2.00');
    expect(m(files(1))).toBe('1 file');
  });

  it('returns null and undefined unchanged', async () => {
    const m = await setup();
    expect(m(null)).toBeNull();
    expect(m(undefined)).toBeUndefined();
    expect(mFallback(null)).toBeNull();
  });

  it('returns a template with values as a Msg and renders it through m', async () => {
    const m = await setup({
      [keyOf`Hello, ${{ name }}!`]: ['Bonjour, ', ['name'], ' !'],
    });
    const greeting = msg`Hello, ${{ name }}!`;
    expect(greeting).toEqual({
      tree: ['Hello, ', ['name'], '!'],
      values: { name: 'Ada' },
      formats: {},
      $_hash: keyOf`Hello, ${{ name }}!`,
    });
    // React only passes plain objects from server to client components.
    expect(Object.getPrototypeOf((greeting as Msg).values)).toBe(
      Object.prototype
    );
    expect(m(greeting)).toBe('Bonjour, Ada !');
    expect(m(greeting, { name: 'Bo' })).toBe('Bonjour, Bo !');
    expect(mFallback(greeting)).toBe('Hello, Ada!');
    expect(mFallback(greeting, { name: 'Bo' })).toBe('Hello, Bo!');
  });

  it('returns a Msg for a template with options', async () => {
    const m = await setup({
      [hashSource({
        source: 'Save',
        dataFormat: 'MESSAGE_TREE',
        context: 'button',
      })]: 'Enregistrer',
    });
    const save = msg({ context: 'button' })`Save`;
    expect(save).toMatchObject({ tree: 'Save', context: 'button' });
    expect(mFallback(save)).toBe('Save');
    expect(m(save)).toBe('Enregistrer');
    expect(m(msg('Save'))).toBe('Save');
  });

  it('reads the same with and without a compiler-injected $_hash', async () => {
    const saveHash = hashSource({ source: 'Save', dataFormat: 'MESSAGE_TREE' });
    const m = await setup({
      [saveHash]: 'Enregistrer',
      injected: ['Bonjour, ', ['name']],
    });
    // The compiler rewrites msg`Save` to msg({ $_hash })`Save`.
    const compiled = msg({ $_hash: saveHash } as never)`Save`;
    expect(compiled).toBe('Save');
    expect(m(compiled)).toBe('Enregistrer');

    const name = 'Ada';
    const greeting = msg({ $_hash: 'injected' } as never)`Hello, ${{ name }}`;
    expect(m(greeting)).toBe('Bonjour, Ada');
  });

  it('keeps dates, bigints, non-finite numbers and undefined as captured', async () => {
    const m = await setup();
    const due = new Date(Date.UTC(2024, 0, 15));
    const nickname = undefined;
    const message = msg`Due ${date({ due }, { style: 'medium', timeZone: 'UTC' })}, ${num({ id: 12n })}, ${{ ratio: NaN }}, ${plural(Infinity, { other: part`${n} left` })}, hi ${{ nickname }}`;
    const expected = 'Due Jan 15, 2024, 12, NaN, ∞ left, hi ';
    expect((message as Msg).values).toEqual({
      due,
      id: 12n,
      ratio: NaN,
      _gt_1: Infinity,
      nickname: undefined,
    });
    // The time zone is formatting context: kept beside the tree, not in it.
    expect((message as Msg).formats).toEqual({ due: { timeZone: 'UTC' } });
    expect((message as Msg).tree).toContainEqual(['due', 'date', 'medium']);
    expect(m(message)).toBe(expected);
    expect(mFallback(message)).toBe(expected);
  });

  it('renders select and plural branches from the tree', async () => {
    const m = await setup();
    const role = 'admin' as 'admin' | 'member';
    const message = msg`${select({ role }, { admin: 'Admin', member: 'Member' })}: ${plural({ count: 2 }, { one: 'one', other: part`${n} items` })}`;
    expect(m(message)).toBe('Admin: 2 items');
    expect(m(message, { role: 'member', count: 1 })).toBe('Member: one');
  });

  it('keeps the tree and hash of an exhaustive select without other', () => {
    const role = 'admin' as 'admin' | 'member';
    expect(
      msg`${select({ role }, { admin: 'Admin', member: 'Member' })}`
    ).toMatchObject({
      tree: [
        ['role', 'select', { admin: 'Admin', member: 'Member', other: '' }],
      ],
      $_hash: '75ec11553ac89144',
    });
    expect(
      msg`${select({ role }, { admin: 'Admin', member: 'Member', other: 'Someone' })}`
    ).toMatchObject({
      tree: [
        [
          'role',
          'select',
          { admin: 'Admin', member: 'Member', other: 'Someone' },
        ],
      ],
      $_hash: '4c826a3fdf3c25d2',
    });
  });

  it('renders any string, including string msg output, as literal text', async () => {
    const m = await setup();
    const encoded = stringMsg('Hello, {name}', { name });
    for (const message of ['Time: 12:30', encoded]) {
      expect(m(message)).toBe(message);
      expect(mFallback(message)).toBe(message);
    }
  });

  it('throws for an object that is not a Msg', async () => {
    const m = await setup();
    const invalid = [
      {},
      { tree: 'Hi', values: {} },
      { tree: [['x', 'bogus']], values: {}, $_hash: 'h' },
      { tree: 'Hi', $_hash: 'h' },
      { tree: [['name']], values: {}, $_hash: 'h' },
      { tree: 'Hi', values: {}, formats: {}, $_hash: 'h', maxChars: 'ten' },
      { tree: 'Hi', values: [], formats: {}, $_hash: 'h' },
      { tree: 'Hi', values: {}, formats: [], $_hash: 'h' },
    ];
    for (const message of invalid) {
      expect(() => m(message as Msg)).toThrow('not a message from msg()');
      expect(() => mFallback(message as Msg)).toThrow(
        'not a message from msg()'
      );
    }
  });

  it('isMsg accepts a Msg sent as JSON and rejects other values', () => {
    const message = msg`Hello, ${{ name }}!`;
    expect(isMsg(JSON.parse(JSON.stringify(message)))).toBe(true);
    const formatted = msg({ maxChars: 20 })`${num(
      { total: 12 },
      { style: 'currency', currency: 'EUR', useGrouping: false }
    )} at ${date({ due: 0 }, { style: 'short', hour12: true })}`;
    expect(isMsg(JSON.parse(JSON.stringify(formatted)))).toBe(true);
    const { tree, $_hash } = message as Msg;
    const invalid = [
      msg('Save'),
      { tree, $_hash },
      { tree: [['name', 'bogus']], values: {}, formats: {}, $_hash },
      { tree, values: [], formats: {}, $_hash },
      { tree, values: {}, formats: [], $_hash },
      { tree, values: {}, formats: {}, $_hash, maxChars: null },
      { tree, values: {}, formats: { total: null }, $_hash },
      { tree, values: {}, formats: { total: { currency: 123 } }, $_hash },
      { tree, values: {}, formats: { total: { style: 'percent' } }, $_hash },
    ];
    for (const value of invalid) expect(isMsg(value)).toBe(false);
  });

  it('keeps an undefined value, so it renders as nothing', async () => {
    const m = await setup();
    const who = undefined;
    expect(m(msg`Hi ${{ who }}!`)).toBe('Hi !');
  });

  it('renders an undefined value dropped by serialization as nothing', async () => {
    const m = await setup();
    const who = undefined;
    // React Flight, like JSON, drops undefined-valued keys.
    const sent = JSON.parse(JSON.stringify(msg`Hi ${{ who }}!`)) as Msg;
    expect(sent.values).toEqual({});
    expect(m(sent)).toBe('Hi !');
    expect(mFallback(sent)).toBe('Hi !');
  });

  it('renders the source when a translation uses a variable the message lacks', async () => {
    const m = await setup({
      [keyOf`Hello, ${{ name }}!`]: ['Bonjour, ', ['nom'], ' !'],
    });
    expect(m(msg`Hello, ${{ name }}!`)).toBe('Hello, Ada!');
    expect(warn).toHaveBeenCalled();
  });

  it('the global m renders with the condition store locale', async () => {
    await setup({
      [keyOf`Hello, ${{ name }}!`]: ['Bonjour, ', ['name'], ' !'],
    });
    expect(globalM(msg`Hello, ${{ name }}!`)).toBe('Bonjour, Ada !');
    expect(globalM(msg`Hello, ${{ name }}!`, { name: 'Bo' })).toBe(
      'Bonjour, Bo !'
    );
    expect(globalM(null)).toBeNull();
  });

  it('the global m renders the source when i18n is disabled', async () => {
    let enableI18n = true;
    await setup({ [keyOf`Save`]: 'Enregistrer' }, 'fr', () => enableI18n);
    expect(globalM(msg('Save'))).toBe('Enregistrer');
    enableI18n = false;
    expect(globalM(msg('Save'))).toBe('Save');
  });

  it('mFallback formats in the default locale of the config, or of the library without one', () => {
    const price = msg`${num({ price: 1234.5 })}`;
    const cut = msg({ maxChars: 4 })`abcdef`;
    expect(mFallback(price)).toBe('1,234.5');
    expect(mFallback(cut)).toBe('abc…');
    initializeI18nConfig({ defaultLocale: 'de', locales: ['de', 'fr'] });
    expect(mFallback(price)).toBe('1.234,5');
    // German cuts like English; Japanese doubles the ellipsis.
    initializeI18nConfig({ defaultLocale: 'ja', locales: ['ja', 'fr'] });
    expect(mFallback(cut)).toBe('ab……');
  });

  it('createMessages reads a custom lookupTranslation', () => {
    initializeI18nConfig({ defaultLocale: 'en', locales: ['en', 'fr'] });
    const lookupTranslation = vi.fn(() => 'Enregistrer');
    const m = createMessages({ getLocale: () => 'fr', lookupTranslation });
    expect(m(msg('Save'))).toBe('Enregistrer');
    expect(lookupTranslation).toHaveBeenCalledWith(
      'Save',
      expect.objectContaining({ $locale: 'fr', $_hash: keyOf`Save` })
    );
  });
});
