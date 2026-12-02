import { hashSource } from 'generaltranslation/id';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getLocale, t } from '../../index';
import { initializeGT, onLocaleChange, setLocale } from '../../index';
import { getI18nCache } from '../../i18n-cache/singleton-operations';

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

describe('gt-i18n/testing', () => {
  beforeEach(() => {
    Reflect.deleteProperty(globalThis, '__generaltranslation');
  });

  it('renders source text with no setup, then the translations a test sets up, with no loader', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    // The entry sets GT up when it is first imported.
    vi.resetModules();
    const testing = await import('../../testing');
    const save = testing.msg('Save');

    expect(`${testing.t`Save`}|${testing.m(save)}`).toBe('Save|Save');
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();

    const heard = vi.fn();
    testing.onLocaleChange(heard);
    const loadTranslations = vi.fn(async () => ({}));
    // Not awaited: it is set up by the time the call returns.
    const ready = testing.initializeGT({
      defaultLocale: 'en',
      locale: 'de',
      translations: catalogs,
      loadTranslations,
    });

    expect(`${testing.t`Save`}|${testing.m(save)}`).toBe('Speichern|Speichern');
    expect(heard).toHaveBeenCalledExactlyOnceWith('de');
    await ready;

    await testing.setLocale('fr');
    expect(testing.t`Save`).toBe('Enregistrer');
    expect(loadTranslations).not.toHaveBeenCalled();
  });

  it('starts in the first preferred locale the app supports or has a catalog for, as the main entry does', async () => {
    const testing = await import('../../testing');

    void testing.initializeGT({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      locale: ['es', 'fr'],
      translations: { fr: catalogs.fr },
    });

    expect(testing.getLocale()).toBe('fr');
    expect(testing.t`Save`).toBe('Enregistrer');

    // 'lookup' truncates fr-CA to fr and nothing else, so de-AT finds no de-DE.
    void testing.initializeGT({
      defaultLocale: 'en',
      locales: ['en', 'de-DE'],
      localeMatcher: 'lookup',
      locale: 'de-AT',
    });
    expect(testing.getLocale()).toBe('en');
  });

  it('leaves a setup that is already there when another copy of the entry is loaded', async () => {
    const testing = await import('../../testing');
    await testing.initializeGT({
      defaultLocale: 'en',
      locale: 'de',
      translations: catalogs,
    });
    // As when a setup file is CommonJS and the test is an ES module.
    vi.resetModules();
    const copy = await import('../../testing');

    expect(copy.initializeGT).not.toBe(testing.initializeGT);
    expect(testing.t`Save`).toBe('Speichern');
  });

  it('exports what the main entry does, and formats as the app’s config says', async () => {
    const testing = await import('../../testing');
    const main = await import('../../index');

    expect(Object.keys(testing).sort()).toEqual(Object.keys(main).sort());

    void testing.initializeGT({ defaultLocale: 'en-GB', timeZone: 'UTC' });
    const at = new Date('2026-01-01T12:00:00Z');
    expect(testing.t`${testing.date({ at })}`).toBe('1 Jan 2026');
  });
});
