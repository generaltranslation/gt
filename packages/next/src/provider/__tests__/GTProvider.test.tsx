import React from 'react';
import type { GTSegmentProps } from '../../utils/types';
import { decodeTranslations } from '../decodeTranslations';
import { encodeTranslations } from '../encodeTranslations';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockGetI18nConfig,
  mockGetLocale,
  mockLoadTranslations,
  mockClientGTProvider,
  mockClientGTSegment,
} = vi.hoisted(() => ({
  mockGetI18nConfig: vi.fn(),
  mockGetLocale: vi.fn(),
  mockLoadTranslations: vi.fn(),
  mockClientGTProvider: vi.fn(),
  mockClientGTSegment: vi.fn(),
}));

// Simulate React's per-render cache for the two encoded string arguments.
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  cache: (fn: (keys: string, values: string) => unknown) => {
    const results = new Map<string, unknown>();
    return (keys: string, values: string) => {
      const id = JSON.stringify([keys, values]);
      if (!results.has(id)) results.set(id, fn(keys, values));
      return results.get(id);
    };
  },
}));

vi.mock('gt-i18n/internal', () => ({
  getI18nConfig: mockGetI18nConfig,
}));

vi.mock('../../request/getLocale', () => ({
  getLocale: mockGetLocale,
}));

vi.mock('@generaltranslation/react-core/pure', () => ({
  getReactI18nCache: () => ({
    loadTranslations: mockLoadTranslations,
  }),
}));

vi.mock('../../utils/client-boundary', () => ({
  Client_GTProvider: mockClientGTProvider,
  Client_GTSegment: mockClientGTSegment,
}));

describe('GTProvider', () => {
  afterEach(() => vi.unstubAllEnvs());
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetLocale.mockResolvedValue('fr');
    mockLoadTranslations.mockResolvedValue({
      hash: 'Salut',
    });
    mockGetI18nConfig.mockReturnValue({
      requiresTranslation: vi.fn().mockReturnValue(true),
    });
  });

  it('passes locale-scoped snapshots to gt-react GTProvider', async () => {
    const { GTProvider } = await import('../GTProvider');

    const element = await GTProvider({ children: 'content' });

    expect(mockGetLocale).toHaveBeenCalled();
    expect(React.isValidElement(element)).toBe(true);
    expect(element).toMatchObject({
      type: mockClientGTProvider,
      props: {
        children: 'content',
        locale: 'fr',
        translations: {
          fr: {
            hash: 'Salut',
          },
        },
      },
    });
  });

  it('compacts only opted-in snapshots and explicit segment tables', async () => {
    const { GTProvider } = await import('../GTProvider');
    const { GTSegment } = await import('../GTSegment');
    const translations = largeTable();
    mockLoadTranslations.mockResolvedValue(translations);
    expect((await GTProvider({})).props.translations.fr).toBe(translations);
    expect((await GTSegment({ translations })).props.translations).toBe(
      translations
    );

    vi.stubEnv('_GENERALTRANSLATION_COMPACT_INLINE', 'true');
    const provider = await GTProvider({});
    const segment = await GTSegment({ translations });
    expect(decodeTranslations(provider.props.translations)).toEqual(
      translations
    );
    expect(segment.props.translations).toEqual(provider.props.translations);
    expect(
      (await GTProvider({ disableProviderStreaming: true })).props.translations
    ).toEqual({ fr: {} });
    const small = { '0000000000000000': 'Bonjour' };
    expect((await GTSegment({ translations: small })).props.translations).toBe(
      small
    );
  });

  it('shares one Flight reference for equal segment tables but observes edits', async () => {
    vi.stubEnv('_GENERALTRANSLATION_COMPACT_INLINE', 'true');
    const { GTSegment } = await import('../GTSegment');
    const translations = largeTable();
    const render = async () =>
      (await GTSegment({ translations })).props.translations;
    const first = await render();
    expect(Array.isArray(first)).toBe(true);
    expect(await render()).toBe(first);

    translations.ffffffffffffffff = 'Salut';
    delete translations['0000000000000000'];
    const changedKeys = await render();
    expect(changedKeys).not.toBe(first);
    expect(changedKeys[0]).not.toBe(first[0]);
    expect(changedKeys[1]).toBe(first[1]);
    expect(decodeTranslations(changedKeys)).toEqual(translations);

    translations.ffffffffffffffff = 'Super';
    const changedValue = await render();
    expect(changedValue).not.toBe(changedKeys);
    expect(changedValue[0]).toBe(changedKeys[0]);
    expect(changedValue[1]).not.toBe(changedKeys[1]);
    expect(decodeTranslations(changedValue)).toEqual(translations);
  });

  it('sends client components no translations with disableProviderStreaming', async () => {
    const { GTProvider } = await import('../GTProvider');

    const element = await GTProvider({
      children: 'content',
      disableProviderStreaming: true,
    });

    expect(mockLoadTranslations).not.toHaveBeenCalled();
    expect(element.props).toMatchObject({
      locale: 'fr',
      translations: { fr: {} },
    });
  });

  it('renders the client GTSegment with the request locale', async () => {
    const { GTSegment } = await import('../GTSegment');

    const element = await GTSegment({
      children: 'content',
      translations: { hash: 'Salut' },
    });

    expect(element).toMatchObject({
      type: mockClientGTSegment,
      props: {
        children: 'content',
        locale: 'fr',
        translations: { hash: 'Salut' },
      },
    });
  });

  it.each([
    ['true', true],
    ['false', false],
    [undefined, false],
  ])(
    'passes build-time locale refresh support %s as boolean %s',
    async (value, expected) => {
      vi.stubEnv(
        '_GENERALTRANSLATION_LOCALE_REFRESH_SUPPORTED',
        value as string | undefined
      );
      const { GTProvider } = await import('../GTProvider');
      const element = await GTProvider({ children: 'content' });
      expect(element.props.supportsLocaleRefresh).toBe(expected);
    }
  );

  it('uses the request locale and skips cached translations when translation is not required', async () => {
    const config = {
      requiresTranslation: vi.fn().mockReturnValue(false),
    };
    mockGetI18nConfig.mockReturnValue(config);
    mockGetLocale.mockResolvedValue('en');

    const { GTProvider } = await import('../GTProvider');

    const element = await GTProvider({
      children: 'content',
    });

    expect(mockGetLocale).toHaveBeenCalled();
    expect(mockLoadTranslations).not.toHaveBeenCalled();
    expect(React.isValidElement(element)).toBe(true);
    expect(element).toMatchObject({
      type: mockClientGTProvider,
      props: {
        locale: 'en',
        translations: {
          en: {},
        },
      },
    });
  });
});

function largeTable(): GTSegmentProps['translations'] {
  return Object.fromEntries(
    Array.from({ length: 256 }, (_, i) => [
      i.toString(16).padStart(16, '0'),
      'Salut',
    ])
  );
}

describe('compact inline translations', () => {
  it('sorts by serialized content then exact hash and round-trips all content', () => {
    const table: GTSegmentProps['translations'] = {
      ...largeTable(),
      '1234567890abcdef': [
        ['n', 'plural', { one: [0, ' item'], other: [0, ' items'] }],
      ],
      ffffffffffffffff: [
        'こんにちは 🌏',
        {
          t: 'Plural',
          i: 1,
          d: { t: 'p', b: { other: false, one: null } },
        },
      ],
      fffffffffffffffe: 'Salut',
      '8000000000000000': true,
      '0001000000000000': null,
      '0000000000000100': '',
      '0123456789abcdef': ['$ref', { t: 'strong', i: 2, c: 'é</script>' }],
    };
    const encoded = encodeTranslations(table)!;
    const [keys, values] = encoded;
    expect(atob(keys)).toHaveLength(Object.keys(table).length * 8);
    expect(atob(keys).slice(0, 8)).toBe('\0\0\0\0\0\0\x01\0');
    expect(JSON.parse(values).slice(0, 2)).toEqual(['', 'Salut']);
    expect(
      encodeTranslations(Object.fromEntries(Object.entries(table).reverse()))
    ).toEqual(encoded);
    expect(decodeTranslations(encoded)).toEqual(table);
    table['fffffffffffffffe'] = 'Bonsoir';
    expect(decodeTranslations(encodeTranslations(table)!)).toEqual(table);
  });

  it.each([
    'custom',
    '0123456789ABCDEF',
    '000000000000000',
    '00000000000000000',
  ])('keeps the whole table plain for key %s', (key) => {
    expect(
      encodeTranslations({ ...largeTable(), [key]: 'Salut' })
    ).toBeUndefined();
  });

  it.each([
    undefined,
    { c: undefined },
    { i: -0 },
    { i: NaN },
    { i: Infinity },
    1n,
    new Date(0),
    Object.assign([], { length: 1 }),
    { toJSON: () => 'changed' },
  ])('keeps non-JSON content plain (case %#)', (value) => {
    expect(
      encodeTranslations({ ...largeTable(), ffffffffffffffff: value } as never)
    ).toBeUndefined();
  });
});
