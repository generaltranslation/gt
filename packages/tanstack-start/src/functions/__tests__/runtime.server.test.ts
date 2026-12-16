import { getRequest } from '@tanstack/react-start/server';
import { initializeI18nConfig } from '@generaltranslation/react-core/pure';
import { hashSource } from 'generaltranslation/id';
import { msg } from 'gt-i18n';
import { I18nCache, setI18nCache } from 'gt-i18n/internal';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AsyncLocalConditionStore } from '../../condition-store/AsyncLocalConditionStore';
import { setConditionStore } from '../../condition-store/singleton';
import { getGT, getLocale, getMessages } from '../runtime.server';

vi.mock('@tanstack/react-start/server', () => ({
  getRequest: vi.fn(() => {
    throw new Error('No StartEvent found in AsyncLocalStorage.');
  }),
  setCookie: vi.fn(),
}));

const config = {
  defaultLocale: 'en',
  locales: ['en', 'fr'],
};

const frenchTranslations = {
  [hashSource({ source: 'Save', dataFormat: 'MESSAGE_TREE' })]: 'Enregistrer',
};

describe('server translation functions', () => {
  beforeEach(() => {
    vi.mocked(getRequest).mockReset();
    Reflect.deleteProperty(globalThis, '__generaltranslation');
    initializeI18nConfig(config);
    setConditionStore(new AsyncLocalConditionStore(config));
    setI18nCache(
      new I18nCache({
        loadTranslations: async (locale) =>
          locale === 'fr' ? frenchTranslations : {},
      })
    );
  });

  it('requires a TanStack Start request', () => {
    expect(() => getLocale()).toThrow(
      'Cannot read GT request state outside a request scope'
    );
  });

  it('binds the translation functions to the request locale at call time', async () => {
    vi.mocked(getRequest).mockReturnValue(
      new Request('https://example.com', {
        headers: { cookie: 'generaltranslation.locale=fr' },
      })
    );
    expect(getLocale()).toBe('fr');
    const t = await getGT();
    const m = await getMessages();

    vi.mocked(getRequest).mockReturnValue(new Request('https://example.com'));
    expect((await getGT())`Save`).toBe('Save');
    expect((await getMessages())(msg`Save`)).toBe('Save');
    expect(t`Save`).toBe('Enregistrer');
    expect(m(msg`Save`)).toBe('Enregistrer');
  });
});
