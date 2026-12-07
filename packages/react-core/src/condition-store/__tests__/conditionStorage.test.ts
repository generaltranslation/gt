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
    });
  });
  afterEach(resetConfig);

  it('reads nothing saved as the platform’s language', () => {
    expect(readConditions(createStorage().storage)).toEqual({
      locale: 'de',
    });
  });

  it('reads back what it saved, under the configured names', () => {
    const { storage, values } = createStorage();

    saveConditions(storage, { locale: 'fr' });

    expect(Object.fromEntries(values)).toEqual({ 'app.locale': 'fr' });
    expect(readConditions(storage)).toEqual({ locale: 'fr' });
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

    expect(conditionStore.getLocale()).toBe('de');
  });
});
