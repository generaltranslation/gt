import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getI18nConfig, initializeI18nConfig } from '../../setup/i18nConfig';
import type { ConfiguredLocale } from 'gt-i18n/internal';
import { StoredConditionStore } from '../StoredConditionStore';

// As a caller that has matched the locale hands it over.
const configured = (locale: string) => locale as ConfiguredLocale;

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

  protected write(name: string, value: string) {
    if (full) throw new Error('full');
    saved.set(name, value);
  }
}

describe('StoredConditionStore', () => {
  beforeEach(() => {
    resetConfig();
    saved.clear();
    full = false;
    initializeI18nConfig({
      defaultLocale: 'en',
      locales: ['en', 'de', 'fr'],
      localeCookieName: 'app.locale',
    });
  });
  afterEach(resetConfig);

  it('starts from the platform’s language when nothing is saved', () => {
    expect(new MemoryConditionStore().getLocale()).toBe('de');
  });

  it('matches what the platform saved once, and keeps a locale it is given', () => {
    saved.set('app.locale', 'fr-CA');
    const resolveSupportedLocale = vi.spyOn(
      getI18nConfig(),
      'resolveSupportedLocale'
    );
    const conditionStore = new MemoryConditionStore();

    conditionStore.setLocale(configured('de'));

    expect(conditionStore.getLocale()).toBe('de');
    expect(resolveSupportedLocale.mock.calls).toEqual([[['fr-CA', 'de-DE']]]);
  });

  it('saves each change under the configured names, and starts from them the next time', () => {
    const conditionStore = new MemoryConditionStore();

    conditionStore.setLocale(configured('fr'));

    expect(Object.fromEntries(saved)).toEqual({ 'app.locale': 'fr' });
    expect(new MemoryConditionStore().getLocale()).toBe('fr');
  });

  it('leaves a condition as it was when the platform fails to save it', () => {
    saved.set('app.locale', 'de');
    const conditionStore = new MemoryConditionStore();
    full = true;

    expect(() => conditionStore.setLocale(configured('fr'))).toThrow('full');

    expect(conditionStore.getLocale()).toBe('de');
  });
});
