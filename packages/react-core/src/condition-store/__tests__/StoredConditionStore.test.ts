import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeI18nConfig } from '../../setup/i18nConfig';
import { StoredConditionStore } from '../StoredConditionStore';

function resetConfig() {
  Reflect.deleteProperty(globalThis, '__generaltranslation');
}

const saved = new Map<string, string>();
let full = false;

// A platform that keeps values in memory, and whose language is German.
class MemoryConditionStore extends StoredConditionStore {
  protected readLocale(name: string) {
    return [...(saved.has(name) ? [saved.get(name)!] : []), 'de-DE'];
  }

  protected read(name: string) {
    return saved.get(name);
  }

  protected write(name: string, value: string) {
    if (full) throw new Error('full');
    saved.set(name, value);
  }
}

const conditionsOf = (conditionStore: StoredConditionStore) => ({
  locale: conditionStore.getLocale(),
  region: conditionStore.getRegion(),
  enableI18n: conditionStore.getEnableI18n(),
});

describe('StoredConditionStore', () => {
  beforeEach(() => {
    resetConfig();
    saved.clear();
    full = false;
    initializeI18nConfig({
      defaultLocale: 'en',
      locales: ['en', 'de', 'fr'],
      localeCookieName: 'app.locale',
      regionCookieName: 'app.region',
      enableI18nCookieName: 'app.enabled',
    });
  });
  afterEach(resetConfig);

  it('starts from the platform’s language, no region and i18n on when nothing is saved', () => {
    expect(conditionsOf(new MemoryConditionStore())).toEqual({
      locale: 'de',
      region: undefined,
      enableI18n: true,
    });
  });

  it('saves each change under the configured names, and starts from them the next time', () => {
    const conditionStore = new MemoryConditionStore();

    conditionStore.setLocale('fr');
    conditionStore.setRegion('CA');
    conditionStore.setEnableI18n(false);

    expect(Object.fromEntries(saved)).toEqual({
      'app.locale': 'fr',
      'app.region': 'CA',
      'app.enabled': 'false',
    });
    expect(conditionsOf(new MemoryConditionStore())).toEqual({
      locale: 'fr',
      region: 'CA',
      enableI18n: false,
    });
  });

  it('saves no region as an empty value, which it reads as none', () => {
    saved.set('app.region', 'CA');
    const conditionStore = new MemoryConditionStore();

    conditionStore.setRegion(undefined);

    expect(Object.fromEntries(saved)).toEqual({ 'app.region': '' });
    expect(new MemoryConditionStore().getRegion()).toBeUndefined();
  });

  it('leaves a condition as it was when the platform fails to save it', () => {
    saved.set('app.locale', 'de');
    const conditionStore = new MemoryConditionStore();
    full = true;

    expect(() => conditionStore.setLocale('fr')).toThrow('full');
    expect(() => conditionStore.setRegion('AT')).toThrow('full');
    expect(() => conditionStore.setEnableI18n(false)).toThrow('full');

    expect(conditionsOf(conditionStore)).toEqual({
      locale: 'de',
      region: undefined,
      enableI18n: true,
    });
  });
});
