import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeI18nConfig } from '../../setup/i18nConfig';
import {
  createStoredConditionStore,
  readConditions,
  saveConditions,
  type ConditionStorage,
} from '../conditionStorage';
import { getReadonlyConditionStore } from '../singleton-operations';

function resetConfig() {
  Reflect.deleteProperty(globalThis, '__generaltranslation');
}

function createStorage(saved: Record<string, string> = {}) {
  const values = new Map(Object.entries(saved));
  const storage: ConditionStorage = {
    readLocale: (name) => [
      ...(values.has(name) ? [values.get(name)!] : []),
      'de-DE',
    ],
    get: (name) => values.get(name),
    set: (name, value) => void values.set(name, value),
  };
  return { storage, values };
}

describe('condition storage', () => {
  beforeEach(() => {
    resetConfig();
    initializeI18nConfig({
      defaultLocale: 'en',
      locales: ['en', 'de', 'fr'],
      localeCookieName: 'app.locale',
      enableI18nCookieName: 'app.enabled',
    });
  });
  afterEach(resetConfig);

  it('reads nothing saved as the platform’s language and i18n on', () => {
    expect(readConditions(createStorage().storage)).toEqual({
      locale: 'de',
      enableI18n: true,
    });
  });

  it('reads back what it saved, under the configured names', () => {
    const { storage, values } = createStorage();

    saveConditions(storage, { locale: 'fr', enableI18n: false });

    expect(Object.fromEntries(values)).toEqual({
      'app.locale': 'fr',
      'app.enabled': 'false',
    });
    expect(readConditions(storage)).toEqual({
      locale: 'fr',
      enableI18n: false,
    });
  });

  it('saves only the conditions it is given', () => {
    const { storage, values } = createStorage({ 'app.locale': 'de' });

    saveConditions(storage, { enableI18n: false });

    expect(Object.fromEntries(values)).toEqual({
      'app.locale': 'de',
      'app.enabled': 'false',
    });
  });

  it('leaves a condition as it was when the storage fails to save it', () => {
    const { storage } = createStorage({ 'app.locale': 'de' });
    createStoredConditionStore({
      ...storage,
      set: () => {
        throw new Error('full');
      },
    });
    const conditionStore = getReadonlyConditionStore();

    expect(() => conditionStore.setLocale('fr')).toThrow('full');
    expect(() => conditionStore.setEnableI18n(false)).toThrow('full');

    expect(conditionStore.getLocale()).toBe('de');
    expect(conditionStore.getEnableI18n()).toBe(true);
  });
});
