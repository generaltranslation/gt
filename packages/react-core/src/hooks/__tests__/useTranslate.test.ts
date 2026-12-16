import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Content } from '@generaltranslation/format';
import type { TranslateLookup } from '../../i18n-store/storeTypes';

const reactMocks = vi.hoisted(() => ({
  useCallback: vi.fn(
    <T extends (...args: unknown[]) => unknown>(callback: T) => callback
  ),
  useSyncExternalStore: vi.fn(),
}));

const storeMocks = vi.hoisted(() => ({
  subscribeToTranslate: vi.fn(() => vi.fn()),
  getTranslateSnapshot: vi.fn(),
  translationsSnapshot: {} as Record<string, Record<string, Content>>,
  onMissingTranslation: vi.fn(),
  devHotReload: false,
}));

vi.mock('react', () => reactMocks);
vi.mock('../../context/context', () => ({ useGTContext: () => undefined }));
vi.mock('../../i18n-store/useI18nStore', () => ({
  useI18nStore: () => ({
    subscribeToTranslate: storeMocks.subscribeToTranslate,
    getTranslateSnapshot: storeMocks.getTranslateSnapshot,
  }),
  useTranslationsSnapshot: () => storeMocks.translationsSnapshot,
}));
vi.mock('../utils/missing-translation', () => ({
  useHandleMissingTranslation: () => storeMocks.onMissingTranslation,
}));
vi.mock('gt-i18n/internal', async (importOriginal) => {
  const actual = await importOriginal<typeof import('gt-i18n/internal')>();
  return {
    ...actual,
    isDevHotReloadEnabled: () => storeMocks.devHotReload,
  };
});

const originalNodeEnv = process.env.NODE_ENV;
const lookup: TranslateLookup = {
  locale: 'fr',
  content: 'Hello',
  options: { $format: 'JSX', $_hash: 'hello' },
};

describe('useTranslate', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    storeMocks.devHotReload = false;
    storeMocks.getTranslateSnapshot.mockReturnValue('Bonjour');
  });

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
  });

  it('reads the snapshot without subscribing via useSyncExternalStore in production', async () => {
    process.env.NODE_ENV = 'production';
    const { useLookup } = await import('../lookup');

    storeMocks.translationsSnapshot = { fr: { hello: 'Bonjour' } };
    expect(useLookup(lookup)).toBe('Bonjour');
    expect(reactMocks.useSyncExternalStore).not.toHaveBeenCalled();
    expect(storeMocks.subscribeToTranslate).not.toHaveBeenCalled();
    expect(storeMocks.getTranslateSnapshot).not.toHaveBeenCalled();
  });

  it('skips lookup in production when lookup is undefined', async () => {
    process.env.NODE_ENV = 'production';
    const { useLookup } = await import('../lookup');

    expect(useLookup(undefined)).toBeUndefined();
    expect(reactMocks.useSyncExternalStore).not.toHaveBeenCalled();
    expect(storeMocks.getTranslateSnapshot).not.toHaveBeenCalled();
  });

  it('subscribes and triggers dev hot reload on miss in development', async () => {
    process.env.NODE_ENV = 'development';
    storeMocks.devHotReload = true;
    storeMocks.getTranslateSnapshot.mockReturnValue(undefined);
    const unsubscribe = vi.fn();
    storeMocks.subscribeToTranslate.mockReturnValue(unsubscribe);
    const listener = vi.fn();

    reactMocks.useSyncExternalStore.mockImplementationOnce(
      (
        subscribe: (cb: () => void) => () => void,
        getSnapshot: () => unknown
      ) => {
        expect(subscribe(listener)).toBe(unsubscribe);
        return getSnapshot();
      }
    );

    const { useTranslate } = await import('../external-store');
    expect(useTranslate(lookup)).toBeUndefined();
    expect(storeMocks.subscribeToTranslate).toHaveBeenCalledTimes(1);
    expect(storeMocks.onMissingTranslation).toHaveBeenCalledWith(lookup);
  });

  it('does not subscribe, hash, or trigger dev hot reload in development when lookup is undefined', async () => {
    process.env.NODE_ENV = 'development';
    storeMocks.devHotReload = true;
    reactMocks.useSyncExternalStore.mockImplementationOnce(
      (
        subscribe: (cb: () => void) => () => void,
        getSnapshot: () => unknown
      ) => {
        const unsub = subscribe(vi.fn());
        unsub();
        return getSnapshot();
      }
    );

    const { useTranslate } = await import('../external-store');
    expect(useTranslate(undefined)).toBeUndefined();
    expect(storeMocks.subscribeToTranslate).not.toHaveBeenCalled();
    expect(storeMocks.getTranslateSnapshot).not.toHaveBeenCalled();
    expect(storeMocks.onMissingTranslation).not.toHaveBeenCalled();
  });
});
