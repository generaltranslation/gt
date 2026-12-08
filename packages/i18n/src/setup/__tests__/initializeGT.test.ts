import { hashSource } from 'generaltranslation/id';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getLocale, getRegion, t } from '../../index';
import { initializeGT, onLocaleChange, setLocale } from '../../index';
import { setEnableI18n, setRegion } from '../../internal';
import { getI18nCache } from '../../i18n-cache/singleton-operations';
import { ReadonlyConditionStore } from '../../condition-store/ReadonlyConditionStore';
import { setWritableConditionStore } from '../../condition-store/singleton-operations';

const key = hashSource({ source: 'Save', dataFormat: 'MESSAGE_TREE' });
const closeKey = hashSource({ source: 'Close', dataFormat: 'MESSAGE_TREE' });
const catalogs: Record<string, Record<string, string>> = {
  de: { [key]: 'Speichern' },
  fr: { [key]: 'Enregistrer' },
};

/** Loads `de` at once and `fr` when the test releases it. */
function createLoader() {
  let started!: () => void;
  let release!: () => void;
  const loading = new Promise<void>((resolve) => (started = resolve));
  const released = new Promise<void>((resolve) => (release = resolve));
  const loadTranslations = vi.fn(async (locale: string) => {
    if (locale === 'fr') {
      started();
      await released;
    }
    return catalogs[locale] ?? {};
  });
  return { loadTranslations, loading, release };
}

describe('initializeGT', () => {
  let loader: ReturnType<typeof createLoader>;
  const config = () => ({
    defaultLocale: 'en',
    locales: ['en', 'de', 'fr'],
    loadTranslations: loader.loadTranslations,
  });

  beforeEach(() => {
    Reflect.deleteProperty(globalThis, '__generaltranslation');
    loader = createLoader();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts in the default locale and renders the source', async () => {
    await initializeGT(config());

    expect(getLocale()).toBe('en');
    expect(t`Save`).toBe('Save');
  });

  it('loads the starting locale before it resolves and never expires it', async () => {
    vi.useFakeTimers();
    await initializeGT({ ...config(), locale: 'de', cacheExpiryTime: 1 });

    vi.advanceTimersByTime(60_000);

    expect(t`Save`).toBe('Speichern');
  });

  it('switches locale only once its translations have loaded', async () => {
    await initializeGT({ ...config(), locale: 'de' });
    const listener = vi.fn();
    const unsubscribe = onLocaleChange(listener);

    const switching = setLocale('fr');
    await loader.loading;
    expect(t`Save`).toBe('Speichern');
    expect(listener).not.toHaveBeenCalled();

    loader.release();
    await switching;
    expect(t`Save`).toBe('Enregistrer');
    expect(listener).toHaveBeenCalledExactlyOnceWith('fr');

    unsubscribe();
    await setLocale('de');
    expect(getLocale()).toBe('de');
    expect(listener).toHaveBeenCalledOnce();
  });

  it('loads a locale that was only given part of its translations, and keeps that part', async () => {
    await initializeGT(config());
    // As a provider given a snapshot does: the locale is in the cache, and its loader has not run.
    getI18nCache().updateTranslations({ de: { [closeKey]: 'Schließen' } });

    await setLocale('de');

    expect(loader.loadTranslations).toHaveBeenCalledWith('de');
    expect(`${t`Save`} ${t`Close`}`).toBe('Speichern Schließen');
  });

  it('keeps what a locale is given while it loads', async () => {
    await initializeGT(config());
    const changed = setLocale('fr');
    await loader.loading;
    getI18nCache().updateTranslations({ fr: { [closeKey]: 'Fermer' } });

    loader.release();
    await changed;

    expect(`${t`Save`} ${t`Close`}`).toBe('Enregistrer Fermer');
  });

  it('keeps the latest of two overlapping locale changes', async () => {
    await initializeGT(config());
    const listener = vi.fn();
    onLocaleChange(listener);

    const first = setLocale('fr');
    await setLocale('de');
    loader.release();
    await first;

    expect(getLocale()).toBe('de');
    expect(listener).toHaveBeenCalledExactlyOnceWith('de');
  });
  it.each([0, 1, 2, 3, 4, 5])(
    'tells listeners once of a change that two overlapping calls ask for, the second %i ticks after the load',
    async (ticks) => {
      await initializeGT(config());
      const listener = vi.fn();
      onLocaleChange(listener);

      const first = setLocale('fr');
      await loader.loading;
      loader.release();
      for (let tick = 0; tick < ticks; tick++) await Promise.resolve();
      await Promise.all([first, setLocale('fr')]);

      expect(listener).toHaveBeenCalledExactlyOnceWith('fr');
    }
  );

  it('keeps the locale when the next one fails to load, and loads it on a later call', async () => {
    await initializeGT({ ...config(), locale: 'de' });
    const listener = vi.fn();
    onLocaleChange(listener);
    loader.loadTranslations.mockRejectedValueOnce(new Error('offline'));

    await expect(setLocale('fr')).rejects.toThrow('offline');
    expect(t`Save`).toBe('Speichern');
    expect(listener).not.toHaveBeenCalled();

    const retry = setLocale('fr');
    await loader.loading;
    loader.release();
    await retry;
    expect(t`Save`).toBe('Enregistrer');
  });

  it('runs every listener there was when the change began, even after one throws or rejects', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await initializeGT(config());
    const heard: string[] = [];
    onLocaleChange(() => {
      onLocaleChange(() => heard.push('added during the change'));
      throw new Error('menu failed');
    });
    onLocaleChange(async () => {
      throw new Error('menu refresh failed');
    });
    onLocaleChange((locale) => heard.push(locale));

    await setLocale('de');

    expect(getLocale()).toBe('de');
    expect(heard).toEqual(['de']);
    // A rejection left unhandled would fail this run, and end a Node program.
    await vi.waitFor(() => expect(error).toHaveBeenCalledTimes(2));
    error.mockRestore();
  });

  it('drops a locale change that was still loading when GT was set up again', async () => {
    await initializeGT(config());
    const listener = vi.fn();
    onLocaleChange(listener);
    const stale = setLocale('fr');
    await loader.loading;

    await initializeGT({ ...config(), locale: 'de' });
    loader.release();
    await stale;

    expect(getLocale()).toBe('de');
    expect(listener).not.toHaveBeenCalled();
  });

  it('keeps the latest change across two copies of the module', async () => {
    await initializeGT(config());
    // As a program that loads both the CommonJS and the ES module build has.
    vi.resetModules();
    const otherCopy = await import('../../index');
    expect(otherCopy.setLocale).not.toBe(setLocale);

    const first = setLocale('fr');
    await loader.loading;
    await otherCopy.setLocale('de');
    loader.release();
    await first;

    expect(getLocale()).toBe('de');
  });
  it('starts with source text, and a warning, when the starting locale fails to load', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    loader.loadTranslations.mockRejectedValueOnce(new Error('offline'));

    await initializeGT({ ...config(), locale: 'de' });

    expect(getLocale()).toBe('de');
    expect(t`Save`).toBe('Save');
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();

    // Loading that locale later changes what was rendered, so listeners hear of it, once.
    const rendered: string[] = [];
    onLocaleChange(() => rendered.push(t`Save`));
    await setLocale('de');
    await setLocale('de');
    expect(rendered).toEqual(['Speichern']);
  });

  it('tells listeners once when the translations of a store that started in source come in, whoever loaded them', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    loader.loadTranslations.mockRejectedValueOnce(new Error('offline'));
    await initializeGT({ ...config(), locale: 'de' });
    warn.mockRestore();
    const heard: string[] = [];
    onLocaleChange((locale) => heard.push(`${locale}:${t`Save`}`));

    // Not a setLocale(): anything that loads the locale, as a getter does.
    await getI18nCache().ensureTranslations('de');
    expect(heard).toEqual(['de:Speichern']);

    await setLocale('de');
    await getI18nCache().ensureTranslations('de');
    expect(heard).toEqual(['de:Speichern']);
  });

  it('tells nobody of the translations of a locale that the store has left by the time they come in', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    loader.loadTranslations.mockRejectedValueOnce(new Error('offline'));
    await initializeGT({ ...config(), locale: 'de' });
    warn.mockRestore();
    const heard: string[] = [];
    onLocaleChange((locale) => heard.push(`${locale}:${t`Save`}`));

    const change = setLocale('fr');
    await loader.loading;
    let finishGerman!: () => void;
    loader.loadTranslations.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => (finishGerman = resolve));
      return catalogs.de;
    });
    const load = getI18nCache().ensureTranslations('de');
    loader.release();
    await change;
    finishGerman();
    await load;

    expect(getLocale()).toBe('fr');
    expect(heard).toEqual(['fr:Enregistrer']);
  });

  it('tells nobody when a cache that was replaced loads the locale the new setup started without', async () => {
    await initializeGT(config());
    const stale = setLocale('fr');
    await loader.loading;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await initializeGT({
      ...config(),
      locale: 'fr',
      loadTranslations: vi
        .fn()
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue(catalogs.fr),
    });
    warn.mockRestore();
    const heard: string[] = [];
    onLocaleChange((locale) => heard.push(`${locale}:${t`Save`}`));

    loader.release();
    await stale;
    expect(heard).toEqual([]);

    await getI18nCache().ensureTranslations('fr');
    expect(heard).toEqual(['fr:Enregistrer']);
  });

  it('hands the change to a store that loads the program again, loading nothing and telling nobody', async () => {
    await initializeGT(config());
    const requested = vi.fn();
    setWritableConditionStore(
      Object.assign(new ReadonlyConditionStore({ locale: 'en' }), {
        changesExternally: true,
        setLocale: requested,
      }) as never
    );
    const listener = vi.fn();
    onLocaleChange(listener);

    await setLocale('fr');

    // The locale it already has is no change to ask for.
    await setLocale('en');

    expect(requested).toHaveBeenCalledExactlyOnceWith('fr');
    expect(loader.loadTranslations).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
  });

  it('tells nobody of a change that a store with one locale did not take', async () => {
    await initializeGT(config());
    setWritableConditionStore(new ReadonlyConditionStore({ locale: 'en' }));
    const listener = vi.fn();
    onLocaleChange(listener);

    await setLocale('de');

    expect(getLocale()).toBe('en');
    expect(listener).not.toHaveBeenCalled();
  });

  it('tells listeners when translation is turned off or the region changes, as what t and m render may have changed', async () => {
    await initializeGT({ ...config(), locale: 'de' });
    const rendered: string[] = [];
    onLocaleChange((locale) =>
      rendered.push(`${locale}:${getRegion()}:${t`Save`}`)
    );

    // Setting what is already set changes nothing, so listeners hear nothing.
    setEnableI18n(false);
    setEnableI18n(false);
    setEnableI18n(true);
    setRegion('AT');
    setRegion('AT');

    expect(rendered).toEqual([
      'de:undefined:Save',
      'de:undefined:Speichern',
      'de:AT:Speichern',
    ]);
  });

  it('does not take a change for the starting locale loading at last, when that locale failed after the change', async () => {
    await initializeGT(config());
    const listener = vi.fn();
    onLocaleChange(listener);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let failDe!: (error: Error) => void;
    loader.loadTranslations.mockImplementation((locale: string) =>
      locale === 'de'
        ? new Promise((_, reject) => (failDe = reject))
        : Promise.resolve(catalogs[locale] ?? {})
    );

    const setUpAgain = initializeGT({ ...config(), locale: 'de' });
    await setLocale('fr');
    failDe(new Error('offline'));
    await setUpAgain;
    await setLocale('fr');

    expect(listener).toHaveBeenCalledExactlyOnceWith('fr');
    warn.mockRestore();
  });

  it('tells listeners once that the starting locale has loaded at last, though a later change failed meanwhile', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    loader.loadTranslations.mockRejectedValueOnce(new Error('offline'));
    await initializeGT({ ...config(), locale: 'de' });
    warn.mockRestore();
    const rendered: string[] = [];
    onLocaleChange(() => rendered.push(t`Save`));
    let finishDe!: () => void;
    const deFinished = new Promise<void>((resolve) => (finishDe = resolve));
    loader.loadTranslations.mockImplementation(async (locale: string) => {
      if (locale === 'fr') throw new Error('offline');
      await deFinished;
      return catalogs.de;
    });

    const retries = [setLocale('de'), setLocale('de')];
    await expect(setLocale('fr')).rejects.toThrow('offline');
    finishDe();
    await Promise.all(retries);

    expect(getLocale()).toBe('de');
    expect(rendered).toEqual(['Speichern']);
  });
});
