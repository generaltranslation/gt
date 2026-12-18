import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { I18nStore } from '../I18nStore';
import { getI18nStore, setI18nStore } from '../singleton-operations';

type TestGlobal = typeof globalThis & {
  __generaltranslation?: {
    reactCore?: {
      i18nStore?: unknown;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
};

function resetI18nStoreGlobal() {
  const globalObj = globalThis as TestGlobal;
  if (globalObj.__generaltranslation?.reactCore) {
    Reflect.deleteProperty(
      globalObj.__generaltranslation.reactCore,
      'i18nStore'
    );
  }
}

function createI18nStoreStub(): I18nStore {
  return {} as I18nStore;
}

describe('react-core i18n store singleton operations', () => {
  beforeEach(() => {
    resetI18nStoreGlobal();
  });

  it('shares the i18n store across module reloads', async () => {
    const store = createI18nStoreStub();

    setI18nStore(store);

    vi.resetModules();
    const reloaded = await import('../singleton-operations');

    expect(reloaded.getI18nStore).not.toBe(getI18nStore);
    expect(reloaded.isI18nStoreInitialized()).toBe(true);
    expect(reloaded.getI18nStore()).toBe(store);
  });
});
