import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { derive } from 'gt-i18n';
import { hashContent } from 'gt-i18n/internal';
import { initializeI18nConfig } from '../../../setup/i18nConfig';
import * as writeChildrenModule from '../../internal/writeChildrenAsObjects';
import { usePrepareT } from '../usePrepareT';

const memoKeys = vi.hoisted(() => [] as unknown[][]);
const hookState = vi.hoisted(() => ({ locale: 'fr', enableI18n: true }));

vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useMemo: <T>(factory: () => T, keys: unknown[]): T => {
    memoKeys.push(keys);
    return factory();
  },
}));

vi.mock('../../../hooks/condition-store', () => ({
  useEnableI18n: () => hookState.enableI18n,
  useLocale: () => hookState.locale,
}));

vi.mock('../../../hooks/i18n-config', () => ({
  useDefaultLocale: () => 'en',
}));

type TestGlobal = typeof globalThis & { __generaltranslation?: unknown };

describe('usePrepareT', () => {
  beforeEach(() => {
    Reflect.deleteProperty(globalThis as TestGlobal, '__generaltranslation');
    hookState.locale = 'fr';
    hookState.enableI18n = true;
    initializeI18nConfig({ defaultLocale: 'en', locales: ['en', 'fr'] });
    memoKeys.length = 0;
    vi.restoreAllMocks();
  });

  it('prepares context={derive(text)} like context={text}, and memoizes on the text', () => {
    const [derived, literal] = [derive('formal'), 'formal'].map(
      (context) =>
        usePrepareT({ sourceChildren: 'Hello', params: { context } }).lookup
          ?.options
    );

    expect(derived).toEqual(literal);
    expect(memoKeys[0]).toEqual(memoKeys[1]);
  });

  it('skips writeChildrenAsObjects and omits lookup and hash when !shouldTranslate and id-tagging is off', () => {
    hookState.locale = 'en';
    const writeSpy = vi.spyOn(writeChildrenModule, 'writeChildrenAsObjects');
    const sourceChildren = React.createElement('b', null, 'Hello');

    const result = usePrepareT({ sourceChildren, params: {} });

    expect(result.shouldTranslate).toBe(false);
    expect(result.lookup).toBeUndefined();
    expect(result.hash).toBeUndefined();
    expect(writeSpy).not.toHaveBeenCalled();
  });

  it('skips writeChildrenAsObjects and returns _hash when !shouldTranslate and _tagIds is true', () => {
    hookState.locale = 'en';
    Reflect.deleteProperty(globalThis as TestGlobal, '__generaltranslation');
    initializeI18nConfig({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      _tagIds: true,
    });
    const writeSpy = vi.spyOn(writeChildrenModule, 'writeChildrenAsObjects');
    const sourceChildren = React.createElement('b', null, 'Hello');

    const result = usePrepareT({
      sourceChildren,
      params: { _hash: 'precomputed-hash' },
    });

    expect(result.shouldTranslate).toBe(false);
    expect(result.lookup).toBeUndefined();
    expect(result.hash).toBe('precomputed-hash');
    expect(writeSpy).not.toHaveBeenCalled();
  });

  it('computes a real tag hash when !shouldTranslate, _tagIds is true, and _hash is absent', () => {
    hookState.locale = 'en';
    Reflect.deleteProperty(globalThis as TestGlobal, '__generaltranslation');
    initializeI18nConfig({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      _tagIds: true,
    });
    const writeSpy = vi.spyOn(writeChildrenModule, 'writeChildrenAsObjects');
    const sourceChildren = React.createElement('b', null, 'Hello');

    const result = usePrepareT({
      sourceChildren,
      params: { context: 'greeting' },
    });

    expect(result.shouldTranslate).toBe(false);
    expect(result.lookup).toBeUndefined();
    expect(writeSpy).toHaveBeenCalledOnce();
    expect(result.hash).toBe(
      hashContent(writeSpy.mock.results[0].value, {
        $format: 'JSX',
        $context: 'greeting',
        $locale: 'en',
      })
    );
  });

  it('returns populated lookup and tag hash when shouldTranslate is true', () => {
    Reflect.deleteProperty(globalThis as TestGlobal, '__generaltranslation');
    initializeI18nConfig({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      _tagIds: true,
    });

    const result = usePrepareT({
      sourceChildren: 'Hello',
      params: { context: 'greeting' },
    });

    expect(result.shouldTranslate).toBe(true);
    expect(result.lookup).toEqual({
      locale: 'fr',
      content: 'Hello',
      options: expect.objectContaining({
        $format: 'JSX',
        $locale: 'fr',
        $context: 'greeting',
        $_hash: result.hash,
      }),
    });
    expect(result.hash).toBe(
      hashContent('Hello', {
        $format: 'JSX',
        $context: 'greeting',
        $locale: 'fr',
      })
    );
  });
});
