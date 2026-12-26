import { describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { getCookieValue } from '../getCookieValue';
import { maxAcceptLanguageEntries, parseAcceptLanguage } from '../request';

it('keeps the server entry and the shared entry on the same parsers', async () => {
  // Typechecking can run before this package has built its own declarations.
  type Parsers = typeof import('../../request');
  const server = await vi.importActual<Parsers>(
    '@generaltranslation/web/server'
  );
  const shared = await vi.importActual<Parsers>(
    '@generaltranslation/web/internal/request'
  );
  expect(server.getRequestLocaleCandidates).toBe(
    shared.getRequestLocaleCandidates
  );
  expect(server.parseAcceptLanguage).toBe(shared.parseAcceptLanguage);
});

it('can be consumed without ambient DOM or Node types', () => {
  const program = ts.createProgram(
    ['client', 'cookies', 'request'].flatMap((entry) => [
      `dist/${entry}.d.mts`,
      `dist/${entry}.d.cts`,
    ]),
    {
      lib: ['lib.es2022.d.ts'],
      types: [],
      strict: true,
      noEmit: true,
      module: ts.ModuleKind.NodeNext,
    }
  );
  expect(
    ts.getPreEmitDiagnostics(program).map((issue) => issue.messageText)
  ).toEqual([]);
}, 30_000);

describe('parseAcceptLanguage', () => {
  it('sorts locale candidates by quality', () => {
    expect(parseAcceptLanguage('es;q=0.5, fr;q=0.9, en')).toEqual([
      'en',
      'fr',
      'es',
    ]);
  });

  it('supports multiple header values', () => {
    expect(parseAcceptLanguage(['es;q=0.5', 'fr;q=0.9'])).toEqual(['fr', 'es']);
  });

  it('preserves header order for equal quality values', () => {
    expect(parseAcceptLanguage('fr, es;q=1, en')).toEqual(['fr', 'es', 'en']);
  });

  it('finds the quality value among other parameters', () => {
    expect(parseAcceptLanguage('es;foo=bar;q=0.5, fr;q=0.9')).toEqual([
      'fr',
      'es',
    ]);
  });

  it('parses at most 32 entries', () => {
    const header = Array.from({ length: 100 }, (_, i) => `x-${i}`).join(',');
    expect(parseAcceptLanguage(header)).toEqual(
      Array.from({ length: 32 }, (_, i) => `x-${i}`)
    );
    expect(parseAcceptLanguage([header, 'en'])).toHaveLength(32);
  });

  it('reads no header value after the first 32 entries', () => {
    const full = Array.from({ length: 40 }, (_, i) => `x-${i}`).join(',');
    const unread = {
      split: () => {
        throw new Error('read past the entry budget');
      },
    } as unknown as string;

    expect(parseAcceptLanguage([full, unread])).toHaveLength(32);
  });

  it('omits wildcards and unacceptable or invalid candidates', () => {
    expect(parseAcceptLanguage('*, en;q=0, es;q=invalid, fr;q=2')).toEqual([]);
  });

  it('caps header value arrays the same as the comma-joined header', () => {
    const values = ['', 'en;q=0.5,'.repeat(maxAcceptLanguageEntries) + 'fr'];

    expect(parseAcceptLanguage(values)).toEqual(
      parseAcceptLanguage(values.join(','))
    );
  });

  it('counts entries across header values toward the cap', () => {
    const locales = Array.from(
      { length: maxAcceptLanguageEntries },
      (_, index) => `en-x-${index}`
    );

    expect(
      parseAcceptLanguage([locales.slice(0, 2).join(','), locales.join(',')])
    ).toEqual([...locales.slice(0, 2), ...locales.slice(0, -2)]);
  });
});

describe('getCookieValue', () => {
  it('reads an exact cookie name without requiring spaces', () => {
    expect(
      getCookieValue('other=value;locale=fr;locale-extra=es', 'locale')
    ).toBe('fr');
  });

  it('decodes cookie values and preserves equals signs', () => {
    expect(getCookieValue('locale=brand%2Dfrench%3Dca', 'locale')).toBe(
      'brand-french=ca'
    );
  });

  it('returns undefined when the cookie is absent', () => {
    expect(getCookieValue('other=value', 'locale')).toBeUndefined();
  });
});
