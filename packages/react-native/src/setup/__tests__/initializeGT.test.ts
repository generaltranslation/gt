import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getTranslationsSnapshot,
  internalInitializeGTSRA,
} from '@generaltranslation/react-core/pure';
import { initializeGT } from '../initializeGT';

const overTheAir = vi.hoisted(() => ({ loadTranslations: async () => ({}) }));

vi.mock('@generaltranslation/react-core/pure', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('@generaltranslation/react-core/pure')
    >();
  return {
    ...actual,
    internalInitializeGTSRA: vi.fn(actual.internalInitializeGTSRA),
  };
});

vi.mock('../overTheAirTranslations', () => ({
  withOverTheAirTranslations: (config: object) => ({
    ...config,
    loadTranslations: overTheAir.loadTranslations,
  }),
}));

describe('initializeGT', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(globalThis, '__generaltranslation');
  });

  it('initializes the i18n config and cache for translation snapshots', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const loadTranslations = vi.fn(async () => ({
      greeting: 'Hola',
    }));

    initializeGT({
      defaultLocale: 'en',
      locales: ['en', 'es'],
      loadTranslations,
    });

    await expect(getTranslationsSnapshot('es')).resolves.toEqual({
      es: { greeting: 'Hola' },
    });
    expect(loadTranslations).toHaveBeenCalledWith('es');
  });

  it.each([
    [true, overTheAir.loadTranslations],
    [false, undefined],
  ])(
    'installs the over-the-air loader only when enabled (%s)',
    (overTheAirTranslations, loadTranslations) => {
      const config = { defaultLocale: 'en', projectId: 'project-1' };

      initializeGT({ ...config, overTheAirTranslations });

      expect(vi.mocked(internalInitializeGTSRA)).toHaveBeenLastCalledWith(
        loadTranslations ? { ...config, loadTranslations } : config
      );
    }
  );
});
