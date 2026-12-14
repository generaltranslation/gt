import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactInitializeGTParams } from '@generaltranslation/react-core/pure';
import { stableStringify } from 'generaltranslation/internal';
import type { Spec } from '../../NativeGtReactNative';
import { noPublishedTranslationsWarning } from '../../errors-dir/warnings';
import {
  hashTranslations,
  withOverTheAirTranslations,
} from '../overTheAirTranslations';

const native = vi.hoisted(() => ({
  module: null as Partial<Spec> | null,
  readFile: vi.fn(),
  writeFile: vi.fn(),
}));

vi.mock('../../NativeGtReactNative', () => ({
  get GtReactNative() {
    return native.module;
  },
}));

const url = 'https://cache.example.com/project-1/fr-FR?branchId=b1';
const name = 'v1-fr.json';
const bundled = { a: 'Bonjour', b: { t: 'b', c: 'Salut' } };
const bundleHash = hashTranslations(bundled);
const fixed = 'Bonsoir';
const kept = { a: [stableStringify('Bonjour'), fixed] };
const added = { n: ['', 'Nouveau'] };
const revalidate = { headers: { 'If-None-Match': 'W/"1"' } };
const empty = noPublishedTranslationsWarning(url);

function stored(
  overrides: Record<string, unknown>,
  file: { url?: string; bundleHash?: number } = {}
) {
  return JSON.stringify({
    url: file.url ?? url,
    bundleHash: file.bundleHash ?? bundleHash,
    etag: 'W/"1"',
    overrides,
  });
}

function written(overrides: Record<string, unknown>) {
  return JSON.stringify({ url, bundleHash, etag: 'W/"2"', overrides });
}

const appliedFile = stored(kept);
const staleFile = stored({ a: [stableStringify('Salut'), fixed] });

function response(status: number, body?: unknown, etag?: string) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: new Headers(etag ? { ETag: etag } : undefined),
    json: async () => body,
  };
}

function setup(config: Partial<ReactInitializeGTParams> = {}) {
  return withOverTheAirTranslations({
    defaultLocale: 'en',
    locales: ['en', 'fr'],
    projectId: 'project-1',
    cacheUrl: 'https://cache.example.com',
    customMapping: { fr: { code: 'fr-FR' } },
    _branchId: 'b1',
    _versionId: 'v1',
    loadTranslations: async () => bundled,
    ...config,
  });
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('withOverTheAirTranslations', () => {
  const fetch = vi.fn();

  beforeEach(() => {
    native.module = { readFile: native.readFile, writeFile: native.writeFile };
    native.readFile.mockReset().mockReturnValue(null);
    native.writeFile.mockReset().mockResolvedValue(undefined);
    fetch.mockReset().mockResolvedValue(response(304));
    vi.stubGlobal('fetch', fetch);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    [
      'uses the bundled translations without a stored file',
      null,
      bundled,
      undefined,
    ],
    [
      'applies a stored translation whose bundled translation is unchanged',
      appliedFile,
      { ...bundled, a: fixed },
      revalidate,
    ],
    [
      'applies a stored translation missing from the bundle',
      stored(added),
      { ...bundled, n: 'Nouveau' },
      revalidate,
    ],
    [
      'skips a stored translation whose bundled translation changed, then downloads in full',
      staleFile,
      bundled,
      undefined,
    ],
    [
      'skips a stored translation the bundle now ships, then downloads in full',
      stored({ a: ['', fixed] }),
      bundled,
      undefined,
    ],
    [
      'skips a malformed stored translation, then downloads in full',
      stored({ a: null }),
      bundled,
      undefined,
    ],
    [
      'ignores a file stored for another URL',
      stored(kept, { url: 'https://cache.example.com/project-2/fr-FR' }),
      bundled,
      undefined,
    ],
    ['ignores an unreadable file', '{', bundled, undefined],
  ])('%s', async (_name, file, expected, request) => {
    native.readFile.mockReturnValue(file);

    await expect(setup().loadTranslations!('fr')).resolves.toEqual(expected);
    expect(native.readFile).toHaveBeenCalledWith(name);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(url, request);
  });

  it('returns before the download settles', async () => {
    fetch.mockReturnValue(new Promise(() => {}));

    await expect(
      Promise.race([
        setup().loadTranslations!('fr'),
        settle().then(() => 'blocked'),
      ])
    ).resolves.toEqual(bundled);
  });

  it.each([
    [
      'going offline',
      appliedFile,
      () => Promise.reject(new TypeError('Network request failed')),
      undefined,
      undefined,
    ],
    [
      'an HTTP error',
      appliedFile,
      () => response(500),
      undefined,
      expect.stringContaining('HTTP 500'),
    ],
    [
      'an empty download',
      appliedFile,
      () => response(200, {}, 'W/"2"'),
      undefined,
      empty,
    ],
    [
      'an array download',
      appliedFile,
      () => response(200, ['x'], 'W/"2"'),
      undefined,
      empty,
    ],
    [
      'a string download',
      appliedFile,
      () => response(200, 'x', 'W/"2"'),
      undefined,
      empty,
    ],
    [
      'a null download',
      appliedFile,
      () => response(200, null, 'W/"2"'),
      undefined,
      empty,
    ],
    [
      'an unchanged download',
      appliedFile,
      () => response(200, { a: fixed, b: bundled.b }, 'W/"1"'),
      undefined,
      undefined,
    ],
    [
      'a download, storing translations that differ from or are missing in the bundle',
      appliedFile,
      () =>
        response(
          200,
          { a: fixed, b: { c: 'Salut', t: 'b' }, n: 'Nouveau' },
          'W/"2"'
        ),
      { ...kept, ...added },
      undefined,
    ],
    [
      'a download without stored keys, keeping only those that replace bundled translations',
      stored({ ...kept, ...added }),
      () => response(200, { b: bundled.b }, 'W/"2"'),
      kept,
      undefined,
    ],
    [
      'a download that reverts a stored key to its bundled translation',
      appliedFile,
      () => response(200, { a: 'Bonjour' }, 'W/"2"'),
      {},
      undefined,
    ],
    [
      'a download, dropping a stored key whose bundled translation changed',
      staleFile,
      () => response(200, { b: bundled.b }, 'W/"2"'),
      {},
      undefined,
    ],
    [
      'a download, recording the new bundle hash',
      stored(kept, { bundleHash: 0 }),
      () => response(200, { a: fixed }, 'W/"2"'),
      kept,
      undefined,
    ],
  ])('after %s', async (_name, file, result, overrides, warning) => {
    native.readFile.mockReturnValue(file);
    fetch.mockImplementation(result);

    await setup().loadTranslations!('fr');
    await settle();

    expect(native.writeFile.mock.calls).toEqual(
      overrides ? [[name, written(overrides)]] : []
    );
    expect(vi.mocked(console.warn).mock.calls).toEqual(
      warning ? [[warning]] : []
    );
  });

  it.each([
    ['an unchanged bundle', bundleHash, [[url, revalidate]], []],
    [
      'a changed bundle',
      0,
      [
        [url, revalidate],
        [url, undefined],
      ],
      [[name, written({ ...kept, ...added })]],
    ],
  ])('after a 304 for %s', async (_name, hash, requests, writes) => {
    native.readFile.mockReturnValue(stored(kept, { bundleHash: hash }));
    fetch
      .mockResolvedValueOnce(response(304))
      .mockResolvedValueOnce(
        response(200, { a: fixed, n: 'Nouveau' }, 'W/"2"')
      );

    await setup().loadTranslations!('fr');
    await settle();

    expect(fetch.mock.calls).toEqual(requests);
    expect(native.writeFile.mock.calls).toEqual(writes);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('warns when the file cannot be written', async () => {
    fetch.mockResolvedValue(response(200, { a: fixed }, 'W/"2"'));
    native.writeFile.mockRejectedValue(new Error('disk full'));

    await setup().loadTranslations!('fr');
    await settle();

    expect(console.warn).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('disk full')
    );
  });

  it('loads and downloads each locale once per launch, retrying a failed bundled load', async () => {
    const loadTranslations = vi
      .fn()
      .mockRejectedValueOnce(new Error('bundle missing'))
      .mockResolvedValue(bundled);
    const { loadTranslations: load } = setup({ loadTranslations });

    await expect(load!('fr')).rejects.toThrow('bundle missing');
    expect(load!('fr')).toBe(load!('fr'));
    await load!('fr');

    expect(loadTranslations).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each([
    ['on web', () => (native.module = null), {}, false],
    ['without projectId', () => {}, { projectId: undefined }, true],
    [
      'without loadTranslations',
      () => {},
      { loadTranslations: undefined },
      true,
    ],
    ['with a null cacheUrl', () => {}, { cacheUrl: null }, true],
    [
      'on a native build without file storage',
      () => (native.module = {}),
      {},
      true,
    ],
    [
      'on an engine without TextEncoder',
      () => vi.stubGlobal('TextEncoder', undefined),
      {},
      true,
    ],
  ])(
    'leaves the config unchanged %s',
    (_name, arrange, config: Partial<ReactInitializeGTParams>, warns) => {
      arrange();
      const params = {
        defaultLocale: 'en',
        projectId: 'project-1',
        loadTranslations: async () => bundled,
        ...config,
      };

      expect(withOverTheAirTranslations(params)).toBe(params);
      expect(console.warn).toHaveBeenCalledTimes(warns ? 1 : 0);
    }
  );
});

describe('hashTranslations', () => {
  it('matches MurmurHash3 x86_32 of the serialized bundle', () => {
    expect(hashTranslations({ a: 'Bonjour' }) >>> 0).toBe(63136169);
  });

  it.each([
    ['a four-byte word', { a: 'Bonjour' }, { a: 'Ronjour' }],
    ['the trailing bytes', { a: 'Bonjour' }, { a: 'Bonjous' }],
    [
      'two same-length edits in high bytes',
      { a: 'Bonjour le monde', b: 'Merci beaucoup' },
      { a: 'Bgnjour le monde', b: 'Mejci beaucoup' },
    ],
  ])('hashes %s of the serialized bundle', (_name, translations, changed) => {
    expect(hashTranslations(translations)).toBe(
      hashTranslations({ ...translations })
    );
    expect(hashTranslations(translations)).not.toBe(hashTranslations(changed));
  });
});
