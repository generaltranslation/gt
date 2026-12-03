import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_CHUNK_PREFIX,
  DEFAULT_COOKIE_NAME,
  DEFAULT_HEADER_DECLARATION,
  DEFAULT_HEADERS_PREFIX,
  DEFAULT_LIVE_SWITCH_CALLEE,
  DEFAULT_LIVE_SWITCH_MAX_BATCH,
  DEFAULT_LOCALE_HEADER,
  DEFAULT_SLOTS_CACHE_CONTROL,
} from '../../core/constants.js';
import {
  getLocaleHash,
  isPrivateHeadersPath,
  matchChunkRequest,
  matchSlotsRequest,
  parseHashToken,
  parseLocaleToken,
  validateRawPathTarget,
} from '../../core/routing.js';
import type {
  AssetStore,
  GTSpliceManifest,
  GTSpliceManifestInput,
} from '../../core/types.js';
import {
  createDefaultLocaleResolver,
  fromAcceptLanguage,
  fromCookie,
  fromHeader,
  fromPathPrefix,
  isI18nDisabled,
  resolveLocaleChain,
} from '../../locale/resolveLocale.js';
import {
  cachedManifest,
  defineManifest,
  ManifestValidationError,
  manifestFromStore,
  validateManifest,
} from '../manifest.js';

const APP = '/assets/app-abc123.js';
const LAZY = '/assets/lazy-def456.js';
const VENDOR = '/assets/vendor-789xyz.js';

function reloadInput(
  overrides: Partial<GTSpliceManifestInput> = {}
): GTSpliceManifestInput {
  return {
    version: 1,
    defaultLocale: 'en',
    locales: ['en', 'fr', 'fr-CA', 'es'],
    chunks: {
      [APP]: {
        locales: {
          fr: { hash: 'frhash01', headerFile: '/_gt-headers/fr/frhash01.json' },
          'fr-CA': {
            hash: 'frcahash01',
            headerFile: '/_gt-headers/fr-CA/frcahash01.json',
          },
          es: { hash: 'eshash01', headerFile: '/_gt-headers/es/eshash01.json' },
        },
      },
      [LAZY]: {
        locales: {
          fr: { hash: 'frhash02', headerFile: '/_gt-headers/fr/frhash02.json' },
        },
      },
    },
    ...overrides,
  };
}

function liveInput(
  overrides: Partial<GTSpliceManifestInput> = {}
): GTSpliceManifestInput {
  return {
    version: 1,
    defaultLocale: 'en',
    locales: ['en', 'fr'],
    liveSwitch: {},
    chunks: {
      [APP]: {
        id: 'layoutAAAAAAAAAA',
        slots: 3,
        locales: {
          en: { hash: 'enhash01', headerFile: '/_gt-headers/en/a.json' },
          fr: { hash: 'frhash01', headerFile: '/_gt-headers/fr/a.json' },
        },
      },
      [LAZY]: {
        id: 'layoutBBBBBBBBBB',
        slots: 1,
        locales: {
          en: { hash: 'enhash02', headerFile: '/_gt-headers/en/b.json' },
          fr: { hash: 'frhash02', headerFile: '/_gt-headers/fr/b.json' },
        },
      },
    },
    ...overrides,
  };
}

/** One hash per locale, as `hashStrategy: 'locale'` builds, with an untranslated chunk. */
function localeHashInput(
  overrides: Partial<GTSpliceManifestInput> = {}
): GTSpliceManifestInput {
  const entry = (file: string) => ({
    hash: 'frlocale01',
    headerFile: `/_gt-headers/fr/${file}.json`,
  });
  return reloadInput({
    locales: ['en', 'fr'],
    chunks: {
      [APP]: { locales: { fr: entry('app') } },
      [LAZY]: { locales: { fr: entry('lazy') } },
    },
    passthroughChunks: [VENDOR],
    ...overrides,
  });
}

function issuePaths(input: unknown): string[] {
  const result = validateManifest(input);
  return result.ok ? [] : result.issues.map((issue) => issue.path);
}

function request(path: string, headers: Record<string, string> = {}): Request {
  return new Request(`https://example.com${path}`, { headers });
}

describe('validateManifest', () => {
  it('applies defaults', () => {
    const result = validateManifest(reloadInput());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.manifest).toMatchObject({
      version: 1,
      defaultLocale: 'en',
      chunkPrefix: DEFAULT_CHUNK_PREFIX,
      headersPrefix: DEFAULT_HEADERS_PREFIX,
      headerDeclaration: DEFAULT_HEADER_DECLARATION,
      headerLocation: 'first-line',
      routing: 'cookie',
      cookieName: DEFAULT_COOKIE_NAME,
      enableI18nCookieName: null,
      localeHeader: DEFAULT_LOCALE_HEADER,
      passthroughChunks: [],
      documents: {},
      liveSwitch: null,
      buildId: null,
    });
    expect(result.manifest.chunks[APP].locales.fr).toEqual({
      hash: 'frhash01',
      headerFile: '/_gt-headers/fr/frhash01.json',
    });
  });

  it.each([
    [null, null],
    ['gt_enable_i18n', 'gt_enable_i18n'],
  ])('accepts enableI18nCookieName %j', (input, expected) => {
    const result = validateManifest(
      reloadInput({ enableI18nCookieName: input })
    );
    expect(result.ok && result.manifest.enableI18nCookieName).toBe(expected);
  });

  it.each([[''], [42], ['a;b']])('rejects enableI18nCookieName %j', (input) => {
    expect(
      issuePaths({ ...reloadInput(), enableI18nCookieName: input })
    ).toEqual(['enableI18nCookieName']);
  });

  it('applies live-switch defaults under the chunk prefix', () => {
    const result = validateManifest(liveInput({ chunkPrefix: '/i18n' }));
    expect(result.ok && result.manifest.liveSwitch).toEqual({
      callee: DEFAULT_LIVE_SWITCH_CALLEE,
      slotsPrefix: '/i18n/slots',
      switchPath: '/i18n/switch',
      maxBatch: DEFAULT_LIVE_SWITCH_MAX_BATCH,
      slotsCacheControl: DEFAULT_SLOTS_CACHE_CONTROL,
    });
  });

  it('reports every issue at once', () => {
    const paths = issuePaths({
      version: 2,
      defaultLocale: 'english!',
      locales: ['fr', 'fr', '../x', 'FR'],
      chunkPrefix: '/_gt',
      headersPrefix: '/_gt/headers',
      headerLocation: 'middle',
      routing: 'dns',
      cookieName: 'bad cookie',
      enableI18nCookieName: 'bad cookie',
      chunks: {
        [APP]: {
          locales: {
            fr: { hash: 'no', headerFile: '/elsewhere/fr.json' },
            'not a locale': { hash: 'abcdefgh', headerFile: '/x' },
            de: { hash: 'abcdefgh', headerFile: '/_gt/headers/../x.json' },
          },
        },
        'relative.js': { locales: {} },
      },
      documents: { fr: 'index.html' },
      buildId: '',
    });
    expect(paths).toEqual(
      expect.arrayContaining([
        'version',
        'defaultLocale',
        'locales[1]',
        'locales[2]',
        'locales[3]',
        'headersPrefix',
        'headerLocation',
        'routing',
        'cookieName',
        'enableI18nCookieName',
        `chunks["${APP}"].locales.fr.hash`,
        `chunks["${APP}"].locales.not a locale`,
        `chunks["${APP}"].locales.de`,
        `chunks["${APP}"].locales.de.headerFile`,
        'chunks["relative.js"]',
        'documents.fr',
        'buildId',
      ])
    );
  });

  it.each([
    ['', 'prefix with no leading slash'],
    ['_gt', 'missing leading slash'],
    ['/_gt/', 'trailing slash'],
    ['/', 'root'],
    ['/a//b', 'empty segment'],
    ['/a/../b', 'dot segment'],
    ['/a/%2e%2E/b', 'encoded dot segment'],
    ['/a%2fb', 'encoded slash'],
    ['/a\\b', 'backslash'],
  ])('rejects chunkPrefix %j (%s)', (chunkPrefix) => {
    expect(issuePaths(reloadInput({ chunkPrefix }))).toContain('chunkPrefix');
  });

  it.each([
    ['/_gt', '/_gt'],
    ['/_gt', '/_gt/headers'],
    ['/_gt/x', '/_gt'],
    ['/_GT', '/_gt'],
  ])('rejects overlapping prefixes %j and %j', (chunkPrefix, headersPrefix) => {
    expect(issuePaths(reloadInput({ chunkPrefix, headersPrefix }))).toContain(
      'headersPrefix'
    );
  });

  it('allows prefixes that share only a name prefix', () => {
    expect(issuePaths(reloadInput())).toEqual([]);
  });

  it.each([
    '/_gt-headers',
    '/_gt-headers/',
    '/_gt-headersX/fr.json',
    '/_gt-headers/../secret.json',
    '/_gt-headers/fr/%2e%2e/x.json',
    '/_gt-headers//fr.json',
    '/public/fr.json',
    'fr.json',
  ])('rejects headerFile %j outside the headers prefix', (headerFile) => {
    const input = reloadInput({
      chunks: { [APP]: { locales: { fr: { hash: 'abcdefgh', headerFile } } } },
    });
    expect(issuePaths(input)).toEqual([
      `chunks["${APP}"].locales.fr.headerFile`,
    ]);
  });

  it('rejects the default locale in reload-only chunks', () => {
    const input = reloadInput({
      chunks: {
        [APP]: {
          locales: {
            en: { hash: 'abcdefgh', headerFile: '/_gt-headers/en/a.json' },
          },
        },
      },
    });
    expect(issuePaths(input)).toEqual([`chunks["${APP}"].locales`]);
  });

  it('requires the default locale, id and slots in live-switch chunks', () => {
    const input = liveInput({
      chunks: {
        [APP]: {
          locales: {
            fr: { hash: 'frhash01', headerFile: '/_gt-headers/fr/a.json' },
          },
        },
      },
    });
    expect(issuePaths(input)).toEqual([
      `chunks["${APP}"].locales`,
      `chunks["${APP}"].id`,
      `chunks["${APP}"].slots`,
    ]);
  });

  it('allows a shared layout id only with matching slot counts', () => {
    const locales = {
      en: { hash: 'enhash01', headerFile: '/_gt-headers/en/a.json' },
      fr: { hash: 'frhash01', headerFile: '/_gt-headers/fr/a.json' },
    };
    const shared = liveInput({
      chunks: {
        [APP]: { id: 'sharedIdAAAAAAAA', slots: 1, locales },
        [LAZY]: { id: 'sharedIdAAAAAAAA', slots: 1, locales },
      },
    });
    expect(issuePaths(shared)).toEqual([]);
    const mismatched = liveInput({
      chunks: {
        [APP]: { id: 'sharedIdAAAAAAAA', slots: 1, locales },
        [LAZY]: { id: 'sharedIdAAAAAAAA', slots: 2, locales },
      },
    });
    expect(issuePaths(mismatched)).toEqual([`chunks["${LAZY}"].id`]);
  });

  it.each([
    [[VENDOR, VENDOR], 'passthroughChunks[1]'],
    [[APP], 'passthroughChunks[0]'],
    [['/_gt/a.js'], 'passthroughChunks[0]'],
    [['vendor.js'], 'passthroughChunks[0]'],
    ['/vendor.js', 'passthroughChunks'],
  ])('rejects passthroughChunks %j', (passthroughChunks, path) => {
    expect(
      issuePaths(
        localeHashInput({ passthroughChunks: passthroughChunks as string[] })
      )
    ).toEqual([path]);
  });

  it('requires one hash per locale for passthroughChunks', () => {
    expect(issuePaths(localeHashInput())).toEqual([]);
    expect(issuePaths(reloadInput({ passthroughChunks: [VENDOR] }))).toEqual([
      'passthroughChunks',
    ]);
  });

  it('rejects chunk locales missing from the locale list', () => {
    const input = reloadInput({ locales: ['en', 'fr'] });
    expect(issuePaths(input)).toEqual([
      `chunks["${APP}"].locales.fr-CA`,
      `chunks["${APP}"].locales.es`,
    ]);
  });

  it('validates documents', () => {
    expect(
      issuePaths(
        reloadInput({
          documents: {
            en: '/index.html',
            fr: '/_gt-headers/fr/index.html',
            de: '/de.html',
            es: '/../es.html',
          },
        })
      )
    ).toEqual(['documents.de', 'documents.es']);
  });

  it('rejects non-objects', () => {
    expect(validateManifest(null)).toEqual({
      ok: false,
      issues: [{ path: '', message: 'must be an object' }],
    });
    expect(issuePaths([])).toEqual(['']);
  });
});

describe('defineManifest', () => {
  it('returns a deeply frozen manifest', () => {
    const manifest = defineManifest(liveInput());
    expect(Object.isFrozen(manifest)).toBe(true);
    expect(Object.isFrozen(manifest.locales)).toBe(true);
    expect(Object.isFrozen(manifest.chunks[APP].locales.fr)).toBe(true);
    expect(Object.isFrozen(manifest.liveSwitch)).toBe(true);
  });

  it('does not freeze or alias the input', () => {
    const input = reloadInput();
    const manifest = defineManifest(input);
    expect(Object.isFrozen(input.chunks)).toBe(false);
    expect(manifest.chunks).not.toBe(input.chunks);
  });

  it('throws every issue', () => {
    try {
      defineManifest({ ...reloadInput(), version: 2 as 1, defaultLocale: '' });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ManifestValidationError);
      expect(
        (error as ManifestValidationError).issues.map((i) => i.path)
      ).toEqual(['version', 'defaultLocale']);
    }
  });
});

function memoryStore(files: Record<string, string>, withText: boolean) {
  const getText = vi.fn(async (path: string) => files[path] ?? null);
  const getHeader = vi.fn(async (path: string) => files[path] ?? null);
  const store: AssetStore = {
    getChunk: async () => null,
    getDocument: async () => null,
    getHeader,
    ...(withText ? { getText } : {}),
  };
  return { store, getText, getHeader };
}

describe('manifestFromStore', () => {
  const json = JSON.stringify(reloadInput());

  it('loads the default path once through getText', async () => {
    const { store, getText, getHeader } = memoryStore(
      { [`${DEFAULT_HEADERS_PREFIX}/manifest.json`]: json },
      true
    );
    const load = manifestFromStore(store);
    const [first, second] = await Promise.all([load(), load()]);
    expect(first).toBe(second);
    expect(await load()).toBe(first);
    expect(getText).toHaveBeenCalledTimes(1);
    expect(getHeader).not.toHaveBeenCalled();
    expect(Object.isFrozen(first)).toBe(true);
  });

  it('falls back to getHeader and a custom path', async () => {
    const { store, getHeader } = memoryStore({ '/m.json': json }, false);
    const manifest = await manifestFromStore(store, '/m.json')();
    expect(manifest.chunks[APP].locales.fr.hash).toBe('frhash01');
    expect(getHeader).toHaveBeenCalledWith('/m.json');
  });

  it('retries after a failed load', async () => {
    const files: Record<string, string> = {};
    const { store, getText } = memoryStore(files, true);
    const load = manifestFromStore(store, '/m.json');
    await expect(load()).rejects.toThrow('not found');
    files['/m.json'] = '{nope';
    await expect(load()).rejects.toThrow('not valid JSON');
    files['/m.json'] = JSON.stringify({ version: 1 });
    await expect(load()).rejects.toBeInstanceOf(ManifestValidationError);
    files['/m.json'] = json;
    expect((await load()).defaultLocale).toBe('en');
    expect(getText).toHaveBeenCalledTimes(4);
  });
});

describe('cachedManifest', () => {
  const first = defineManifest(reloadInput({ buildId: 'one' }));
  const second = defineManifest(reloadInput({ buildId: 'two' }));

  it('dedupes concurrent loads and reloads after the TTL', async () => {
    let time = 0;
    const loader = vi
      .fn<() => Promise<GTSpliceManifest>>()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second);
    const get = cachedManifest(loader, { ttlMs: 100, now: () => time });
    const results = await Promise.all([get(), get(), get()]);
    expect(results).toEqual([first, first, first]);
    time = 99;
    expect(await get()).toBe(first);
    expect(loader).toHaveBeenCalledTimes(1);
    time = 100;
    expect(await get()).toBe(second);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('keeps the last good manifest when a refresh fails', async () => {
    let time = 0;
    const failure = new Error('store down');
    const onError = vi.fn();
    const loader = vi
      .fn<() => GTSpliceManifest>()
      .mockReturnValueOnce(first)
      .mockImplementationOnce(() => {
        throw failure;
      })
      .mockReturnValueOnce(second);
    const get = cachedManifest(loader, { ttlMs: 10, now: () => time, onError });
    expect(await get()).toBe(first);
    time = 20;
    expect(await get()).toBe(first);
    expect(onError).toHaveBeenCalledWith(failure);
    time = 25;
    expect(await get()).toBe(first);
    expect(loader).toHaveBeenCalledTimes(2);
    time = 31;
    expect(await get()).toBe(second);
  });

  it('rejects and retries when the first load fails', async () => {
    const loader = vi
      .fn<() => Promise<GTSpliceManifest>>()
      .mockRejectedValueOnce(new Error('cold'))
      .mockResolvedValueOnce(first);
    const get = cachedManifest(loader);
    await expect(get()).rejects.toThrow('cold');
    expect(await get()).toBe(first);
    expect(await get()).toBe(first);
    expect(loader).toHaveBeenCalledTimes(2);
  });
});

describe('tokens', () => {
  it.each([
    ['en', 'en'],
    ['fr-CA', 'fr-CA'],
    ['zh-Hant-TW', 'zh-Hant-TW'],
    ['e', null],
    ['english', null],
    ['en_US', null],
    ['../en', null],
    ['', null],
  ])('parseLocaleToken(%j) is %j', (value, expected) => {
    expect(parseLocaleToken(value)).toBe(expected);
  });

  it.each([
    ['abc123', 'abc123'],
    ['A-b_C-123', 'A-b_C-123'],
    ['abc12', null],
    ['a'.repeat(65), null],
    ['abc.123', null],
  ])('parseHashToken(%j) is %j', (value, expected) => {
    expect(parseHashToken(value)).toBe(expected);
  });
});

describe('validateRawPathTarget', () => {
  it('splits a valid target', () => {
    expect(validateRawPathTarget('/_gt/fr/abc123/a.js?x=%2F1')).toEqual({
      ok: true,
      pathname: '/_gt/fr/abc123/a.js',
      search: '?x=%2F1',
    });
    expect(validateRawPathTarget('https://example.com/a.js')).toEqual({
      ok: true,
      pathname: '/a.js',
      search: '',
    });
  });

  it.each([
    ['/_gt/../_gt-headers/manifest.json', 'dot-segment'],
    ['/_gt/fr/./a.js', 'dot-segment'],
    ['/_gt/fr/%2e%2e/a.js', 'dot-segment'],
    ['/_gt/fr/%2E/a.js', 'dot-segment'],
    ['/_gt/fr/.%2E/a.js', 'dot-segment'],
    ['/_gt/fr%2f..%2fa.js', 'encoded-separator'],
    ['/_gt/fr%2Fa.js', 'encoded-separator'],
    ['/_gt/fr%5ca.js', 'encoded-separator'],
    ['/_gt/fr%5Ca.js', 'encoded-separator'],
    ['/_gt\\fr\\a.js', 'backslash'],
    ['/_gt/fr/a.js%00', 'encoded-nul'],
    ['/_gt/fr/a.js\u0000', 'control-character'],
    ['/_gt/fr/a\n.js', 'control-character'],
    ['/_gt/fr/a\u007f.js', 'control-character'],
    ['//_gt/fr/a.js', 'empty-segment'],
    ['/_gt//fr/a.js', 'empty-segment'],
    ['/_gt/fr/%zz.js', 'malformed-percent-encoding'],
    ['_gt/fr/a.js', 'not-origin-form'],
  ])('rejects %j', (target, reason) => {
    expect(validateRawPathTarget(target)).toEqual({ ok: false, reason });
  });
});

describe('isPrivateHeadersPath', () => {
  it.each([
    '/_gt-headers',
    '/_gt-headers/',
    '/_gt-headers/manifest.json',
    '/_gt-headers/fr/abc.json',
    '//_gt-headers/manifest.json',
    '///_gt-headers//fr//abc.json',
    '/%5Fgt-headers/manifest.json',
    '/%5fgt-headers/manifest.json',
    '/_GT-HEADERS/manifest.json',
    '/_Gt-Headers/fr/abc.json',
    '/_gt-headers%2fmanifest.json',
    '/_gt-headers%2Ffr%2Fabc.json',
    '/%255Fgt-headers/manifest.json',
    '/_gt-headers%5cmanifest.json',
    '/_gt-headers\\manifest.json',
    '\\_gt-headers\\manifest.json',
    '/x/../_gt-headers/manifest.json',
    '/x/%2e%2e/_gt-headers/manifest.json',
    '/./_gt-headers/manifest.json',
    '/_gt-headers./manifest.json',
    '/_gt-headers;jsessionid=1/manifest.json',
    '/_gt-headers%00/manifest.json',
    '/_gt-headers/manifest.json?x=1',
    'https://example.com/_gt-headers/manifest.json',
  ])('blocks %j', (target) => {
    expect(isPrivateHeadersPath(target)).toBe(true);
  });

  it.each([
    '/',
    '/_gt/fr/abc123/assets/app.js',
    '/_gt-headersX/manifest.json',
    '/assets/_gt-headers/x.json',
    '/?path=/_gt-headers/manifest.json',
  ])('allows %j', (target) => {
    expect(isPrivateHeadersPath(target)).toBe(false);
  });

  it('uses a custom prefix', () => {
    expect(isPrivateHeadersPath('/Server/GT/x.json', '/server/gt')).toBe(true);
    expect(isPrivateHeadersPath('/_gt-headers/x.json', '/server/gt')).toBe(
      false
    );
  });
});

describe('matchChunkRequest', () => {
  const manifest = defineManifest(reloadInput());
  const previous = defineManifest(
    reloadInput({
      chunks: {
        [APP]: {
          locales: {
            fr: { hash: 'oldfrhash', headerFile: '/_gt-headers/fr/old.json' },
          },
        },
        '/assets/removed-111.js': {
          locales: {
            fr: { hash: 'oldfrhash', headerFile: '/_gt-headers/fr/rm.json' },
          },
        },
      },
    })
  );

  it('matches an allowlisted chunk', () => {
    expect(matchChunkRequest(manifest, `/_gt/fr-CA/frcahash01${APP}`)).toEqual({
      kind: 'chunk',
      locale: 'fr-CA',
      hash: 'frcahash01',
      file: APP,
      headerFile: '/_gt-headers/fr-CA/frcahash01.json',
      chunk: manifest.chunks[APP],
      manifest,
      isPrevious: false,
    });
  });

  it('decodes percent-encoded UTF-8 and space chunk filenames and percent-encodes redirect URLs', () => {
    const unicodeChunk = '/assets/Über.js';
    const spaceChunk = '/assets/my app.js';
    const specialManifest = defineManifest(
      reloadInput({
        chunks: {
          [unicodeChunk]: {
            locales: {
              fr: { hash: 'frhash01', headerFile: '/_gt-headers/fr/uber.json' },
            },
          },
          [spaceChunk]: {
            locales: {
              fr: {
                hash: 'frhash01',
                headerFile: '/_gt-headers/fr/myapp.json',
              },
            },
          },
        },
      })
    );

    expect(
      matchChunkRequest(specialManifest, '/_gt/fr/frhash01/assets/%C3%9Cber.js')
    ).toEqual({
      kind: 'chunk',
      locale: 'fr',
      hash: 'frhash01',
      file: unicodeChunk,
      headerFile: '/_gt-headers/fr/uber.json',
      chunk: specialManifest.chunks[unicodeChunk],
      manifest: specialManifest,
      isPrevious: false,
    });
    expect(
      matchChunkRequest(specialManifest, '/_gt/fr/frhash01/assets/my%20app.js')
    ).toEqual({
      kind: 'chunk',
      locale: 'fr',
      hash: 'frhash01',
      file: spaceChunk,
      headerFile: '/_gt-headers/fr/myapp.json',
      chunk: specialManifest.chunks[spaceChunk],
      manifest: specialManifest,
      isPrevious: false,
    });
    expect(
      matchChunkRequest(
        specialManifest,
        '/_gt/fr/frhash01/assets/%C3%9Cber.js.map'
      )
    ).toEqual({
      kind: 'sourcemap',
      locale: 'fr',
      hash: 'frhash01',
      englishMapPath: '/assets/%C3%9Cber.js.map',
    });
    expect(
      matchChunkRequest(specialManifest, '/_gt/fr/oldfrhash/assets/my%20app.js')
    ).toEqual({
      kind: 'stale-hash',
      locale: 'fr',
      requestedHash: 'oldfrhash',
      currentHash: 'frhash01',
      file: spaceChunk,
      canonicalUrl: '/_gt/fr/frhash01/assets/my%20app.js',
    });
  });

  it('preserves URL-encoded manifest keys and distinguishes literal and percent-encoded siblings', () => {
    const encodedSpace = '/assets/my%20app.js';
    const encodedHash = '/assets/report%231.js';
    const encodedOnly = defineManifest(
      reloadInput({
        chunks: {
          [encodedSpace]: {
            locales: {
              fr: { hash: 'frhash01', headerFile: '/_gt-headers/fr/enc.json' },
            },
          },
          [encodedHash]: {
            locales: {
              fr: {
                hash: 'frhash01',
                headerFile: '/_gt-headers/fr/report.json',
              },
            },
          },
        },
      })
    );

    expect(
      matchChunkRequest(encodedOnly, '/_gt/fr/frhash01/assets/my%20app.js')
    ).toMatchObject({ kind: 'chunk', file: encodedSpace });
    expect(
      matchChunkRequest(encodedOnly, '/_gt/fr/frhash01/assets/report%231.js')
    ).toMatchObject({ kind: 'chunk', file: encodedHash });
    expect(
      matchChunkRequest(
        encodedOnly,
        '/_gt/fr/frhash01/assets/report%231.js.map'
      )
    ).toEqual({
      kind: 'sourcemap',
      locale: 'fr',
      hash: 'frhash01',
      englishMapPath: '/assets/report%231.js.map',
    });
    expect(
      matchChunkRequest(encodedOnly, '/_gt/fr/oldfrhash/assets/my%20app.js')
    ).toEqual({
      kind: 'stale-hash',
      locale: 'fr',
      requestedHash: 'oldfrhash',
      currentHash: 'frhash01',
      file: encodedSpace,
      canonicalUrl: '/_gt/fr/frhash01/assets/my%20app.js',
    });

    const literalSpace = '/assets/my app.js';
    const both = defineManifest(
      reloadInput({
        chunks: {
          [literalSpace]: {
            locales: {
              fr: { hash: 'frhash01', headerFile: '/_gt-headers/fr/lit.json' },
            },
          },
          [encodedSpace]: {
            locales: {
              fr: { hash: 'frhash01', headerFile: '/_gt-headers/fr/enc.json' },
            },
          },
        },
      })
    );
    expect(
      matchChunkRequest(both, '/_gt/fr/frhash01/assets/my%20app.js')
    ).toMatchObject({ kind: 'chunk', file: literalSpace });
    expect(
      matchChunkRequest(both, '/_gt/fr/frhash01/assets/my%2520app.js')
    ).toMatchObject({ kind: 'chunk', file: encodedSpace });
  });

  it('ignores the query string', () => {
    expect(matchChunkRequest(manifest, `/_gt/fr/frhash01${APP}?v=1`).kind).toBe(
      'chunk'
    );
  });

  it('matches chunks from previous manifests', () => {
    expect(
      matchChunkRequest(manifest, `/_gt/fr/oldfrhash${APP}`, [previous])
    ).toMatchObject({
      kind: 'chunk',
      headerFile: '/_gt-headers/fr/old.json',
      manifest: previous,
      isPrevious: true,
    });
    expect(
      matchChunkRequest(manifest, '/_gt/fr/oldfrhash/assets/removed-111.js', [
        previous,
      ])
    ).toMatchObject({ kind: 'chunk', isPrevious: true });
  });

  it('matches source maps', () => {
    expect(matchChunkRequest(manifest, `/_gt/fr/frhash01${APP}.map`)).toEqual({
      kind: 'sourcemap',
      locale: 'fr',
      hash: 'frhash01',
      englishMapPath: `${APP}.map`,
    });
  });

  it('redirects a stale hash to the current URL', () => {
    expect(matchChunkRequest(manifest, `/_gt/fr/oldfrhash${APP}`)).toEqual({
      kind: 'stale-hash',
      locale: 'fr',
      requestedHash: 'oldfrhash',
      currentHash: 'frhash01',
      file: APP,
      canonicalUrl: `/_gt/fr/frhash01${APP}`,
    });
    expect(
      matchChunkRequest(manifest, `/_gt/fr/oldfrhash${APP}.map`)
    ).toMatchObject({
      kind: 'stale-hash',
      canonicalUrl: `/_gt/fr/frhash01${APP}.map`,
    });
  });

  it.each([
    [`/_gt/es/frhash01${LAZY}`, 404, 'unknown-chunk'],
    [`/_gt/en/frhash01${APP}`, 404, 'unknown-chunk'],
    [`/_gt/de/frhash01${APP}`, 404, 'unknown-chunk'],
    ['/_gt/fr/frhash01/assets/other.js', 404, 'unknown-chunk'],
    ['/_gt/fr/frhash01/', 404, 'unknown-chunk'],
    ['/_gt/fr/frhash01', 404, 'unknown-chunk'],
    ['/_gt', 404, 'unknown-chunk'],
    [`/_gt/français/frhash01${APP}`, 400, 'invalid-locale'],
    [`/_gt/fr/bad.hash${APP}`, 400, 'invalid-hash'],
    [`/_gt/fr/frhash01/assets/../app.js`, 400, 'dot-segment'],
    [`/_gt/fr/frhash01/assets/%2e%2e/app.js`, 400, 'dot-segment'],
    [`/_gt/fr/frhash01/assets%2fapp.js`, 400, 'encoded-separator'],
    [`/_gt/fr/frhash01/assets%5capp.js`, 400, 'encoded-separator'],
    [`/_gt/fr/frhash01/assets/%E0%A4%A.js`, 400, 'malformed-percent-encoding'],
    [`/_gt/fr/frhash01/assets/%FF.js`, 400, 'malformed-percent-encoding'],
    [`/_gt/fr/frhash01/assets/bad%0a.js`, 400, 'malformed-percent-encoding'],
    [`/_gt/fr/frhash01\\assets\\app.js`, 400, 'backslash'],
    [`/_gt/fr/frhash01${APP}%00`, 400, 'encoded-nul'],
    [`//_gt/fr/frhash01${APP}`, 400, 'empty-segment'],
    [`/x/../_gt/fr/frhash01${APP}`, 400, 'dot-segment'],
  ])('rejects %j with %i', (target, status, reason) => {
    expect(matchChunkRequest(manifest, target)).toEqual({
      kind: 'invalid',
      status,
      reason,
    });
  });

  it.each([
    '/',
    APP,
    '/_gtx/fr/frhash01/a.js',
    '/_gt-headers/manifest.json',
    '/foo//bar',
    '/foo/../bar',
  ])('passes %j', (target) => {
    expect(matchChunkRequest(manifest, target)).toEqual({ kind: 'pass' });
  });

  describe('with one hash per locale', () => {
    const localeHash = defineManifest(localeHashInput());
    const before = defineManifest(
      localeHashInput({
        chunks: {
          [APP]: {
            locales: {
              fr: {
                hash: 'frlocale00',
                headerFile: '/_gt-headers/fr/old.json',
              },
            },
          },
        },
      })
    );

    it('knows the hash of each locale', () => {
      expect(getLocaleHash(localeHash, 'fr')).toBe('frlocale01');
      expect(getLocaleHash(localeHash, 'en')).toBeUndefined();
      expect(getLocaleHash(manifest, 'fr')).toBeUndefined();
    });

    it("serves a passthrough chunk under its locale's hash", () => {
      expect(
        matchChunkRequest(localeHash, `/_gt/fr/frlocale01${VENDOR}`)
      ).toEqual({
        kind: 'passthrough',
        locale: 'fr',
        hash: 'frlocale01',
        file: VENDOR,
        manifest: localeHash,
        isPrevious: false,
      });
      expect(
        matchChunkRequest(localeHash, `/_gt/fr/frlocale00${VENDOR}`, [before])
      ).toMatchObject({ kind: 'passthrough', isPrevious: true });
      expect(
        matchChunkRequest(localeHash, `/_gt/fr/frlocale01${VENDOR}.map`).kind
      ).toBe('sourcemap');
    });

    it.each([
      [`/_gt/fr/frlocale00${VENDOR}`, 'stale-hash'],
      [`/_gt/en/frlocale01${VENDOR}`, 'invalid'],
      [`/_gt/de/frlocale01${VENDOR}`, 'invalid'],
      ['/_gt/fr/frlocale01/assets/unlisted.js', 'invalid'],
    ])('does not serve %j as a passthrough chunk', (target, kind) => {
      expect(matchChunkRequest(localeHash, target).kind).toBe(kind);
    });
  });

  it('passes live-switch routes under the chunk prefix', () => {
    const live = defineManifest(liveInput());
    expect(
      matchChunkRequest(live, '/_gt/slots/fr/layoutAAAAAAAAAA.json')
    ).toEqual({ kind: 'pass' });
    expect(matchChunkRequest(live, '/_gt/switch?locale=fr')).toEqual({
      kind: 'pass',
    });
    expect(matchChunkRequest(live, `/_gt/en/enhash01${APP}`).kind).toBe(
      'chunk'
    );
  });
});

describe('matchSlotsRequest', () => {
  const manifest = defineManifest(liveInput());
  const previous = defineManifest(
    liveInput({
      chunks: {
        '/assets/old-999.js': {
          id: 'layoutOLDOLDOLD1',
          slots: 2,
          locales: {
            en: { hash: 'enhash09', headerFile: '/_gt-headers/en/old.json' },
            fr: { hash: 'frhash09', headerFile: '/_gt-headers/fr/old.json' },
          },
        },
      },
    })
  );

  it('passes when live switching is off', () => {
    expect(
      matchSlotsRequest(defineManifest(reloadInput()), '/_gt/slots/fr/x.json')
    ).toEqual({ kind: 'pass' });
  });

  it('matches a per-chunk slots file', () => {
    expect(
      matchSlotsRequest(manifest, '/_gt/slots/fr/layoutAAAAAAAAAA.json')
    ).toEqual({
      kind: 'slot',
      locale: 'fr',
      id: 'layoutAAAAAAAAAA',
      headerFile: '/_gt-headers/fr/a.json',
      slots: 3,
      manifest,
      isPrevious: false,
    });
    expect(
      matchSlotsRequest(manifest, '/_gt/slots/en/layoutOLDOLDOLD1.json', [
        previous,
      ])
    ).toMatchObject({
      kind: 'slot',
      headerFile: '/_gt-headers/en/old.json',
      manifest: previous,
      isPrevious: true,
    });
  });

  it('matches a deduplicated, sorted batch', () => {
    expect(
      matchSlotsRequest(
        manifest,
        '/_gt/switch?locale=fr&chunks=layoutBBBBBBBBBB,layoutAAAAAAAAAA,layoutBBBBBBBBBB,layoutOLDOLDOLD1',
        [previous]
      )
    ).toEqual({
      kind: 'batch',
      locale: 'fr',
      ids: ['layoutAAAAAAAAAA', 'layoutBBBBBBBBBB', 'layoutOLDOLDOLD1'],
      entries: [
        {
          id: 'layoutAAAAAAAAAA',
          headerFile: '/_gt-headers/fr/a.json',
          slots: 3,
          isPrevious: false,
        },
        {
          id: 'layoutBBBBBBBBBB',
          headerFile: '/_gt-headers/fr/b.json',
          slots: 1,
          isPrevious: false,
        },
        {
          id: 'layoutOLDOLDOLD1',
          headerFile: '/_gt-headers/fr/old.json',
          slots: 2,
          isPrevious: true,
        },
      ],
      manifest,
    });
  });

  it('enforces maxBatch', () => {
    const small = defineManifest(liveInput({ liveSwitch: { maxBatch: 1 } }));
    expect(
      matchSlotsRequest(
        small,
        '/_gt/switch?locale=fr&chunks=layoutAAAAAAAAAA,layoutBBBBBBBBBB'
      )
    ).toMatchObject({
      kind: 'invalid',
      status: 400,
      errorCode: 'too-many-chunks',
    });
  });

  it.each([
    ['/_gt/switch?locale=fr&chunks=layoutZZZZZZZZZZ', 404, 'unknown-chunk'],
    ['/_gt/switch?locale=fr&chunks=layoutOLDOLDOLD1', 404, 'unknown-chunk'],
    ['/_gt/switch?locale=de&chunks=layoutAAAAAAAAAA', 404, 'unknown-locale'],
    ['/_gt/switch?locale=../x&chunks=layoutAAAAAAAAAA', 400, 'invalid-locale'],
    ['/_gt/switch?chunks=layoutAAAAAAAAAA', 400, 'invalid-locale'],
    ['/_gt/switch?locale=fr', 400, 'invalid-chunk-id'],
    ['/_gt/switch?locale=fr&chunks=a.b', 400, 'invalid-chunk-id'],
    ['/_gt/slots/fr/layoutZZZZZZZZZZ.json', 404, 'unknown-chunk'],
    ['/_gt/slots/fr/layoutAAAAAAAAAA.js', 404, 'unknown-chunk'],
    ['/_gt/slots/fr/x/layoutAAAAAAAAAA.json', 404, 'unknown-chunk'],
    ['/_gt/slots/de!/layoutAAAAAAAAAA.json', 400, 'invalid-locale'],
    ['/_gt/slots/fr/bad.id.json', 400, 'invalid-chunk-id'],
  ])('rejects %j', (target, status, errorCode) => {
    expect(matchSlotsRequest(manifest, target)).toMatchObject({
      kind: 'invalid',
      status,
      errorCode,
    });
  });

  it('rejects traversal under the slots prefix and passes other paths', () => {
    expect(
      matchSlotsRequest(manifest, '/_gt/slots/fr/%2e%2e/x.json')
    ).toMatchObject({ kind: 'invalid', status: 400, reason: 'dot-segment' });
    expect(matchSlotsRequest(manifest, `/_gt/fr/frhash01${APP}`)).toEqual({
      kind: 'pass',
    });
    expect(matchSlotsRequest(manifest, '/foo//bar')).toEqual({ kind: 'pass' });
  });
});

describe('locale resolvers', () => {
  const manifest = defineManifest(
    reloadInput({ cookieName: 'my_locale', localeHeader: 'x-my-locale' })
  );

  it.each([
    ['/fr-CA/orders', 'fr-CA'],
    ['/fr-ca/orders', 'fr-CA'],
    ['/fr', 'fr'],
    ['/de/orders', undefined],
    ['/orders', undefined],
    ['/', undefined],
  ])('fromPathPrefix(%j) is %j without Vary', (path, locale) => {
    expect(fromPathPrefix(request(path), manifest)).toEqual(
      locale === undefined ? {} : { locale }
    );
  });

  it.each([
    ['my_locale=fr', 'fr'],
    ['a=1; my_locale="es"; b=2', 'es'],
    ['my_locale=fr%2DCA', 'fr-CA'],
    ['gt_locale=fr', undefined],
    ['my_locale=de', undefined],
    ['my_locale=%E0%A4%A', undefined],
  ])('fromCookie(%j) is %j and varies on Cookie', (cookie, locale) => {
    expect(fromCookie(request('/', { cookie }), manifest)).toEqual({
      ...(locale === undefined ? {} : { locale }),
      vary: ['Cookie'],
    });
  });

  it.each([
    ['gt_enable_i18n', 'gt_enable_i18n=false', true],
    ['gt_enable_i18n', 'a=1; gt_enable_i18n="false"', true],
    ['gt_enable_i18n', 'gt_enable_i18n=true', false],
    ['gt_enable_i18n', 'gt_enable_i18n=FALSE', false],
    ['gt_enable_i18n', 'other=false', false],
    ['gt_enable_i18n', undefined, false],
    [null, 'gt_enable_i18n=false', false],
  ] as const)(
    'isI18nDisabled with cookie name %j and Cookie %j is %j',
    (enableI18nCookieName, cookie, expected) => {
      const disabling = defineManifest(reloadInput({ enableI18nCookieName }));
      expect(
        isI18nDisabled(
          request('/', cookie === undefined ? {} : { cookie }),
          disabling
        )
      ).toBe(expected);
    }
  );

  it('fromHeader reads the configured header', () => {
    expect(fromHeader(request('/', { 'x-my-locale': 'ES' }), manifest)).toEqual(
      { locale: 'es', vary: ['x-my-locale'] }
    );
    expect(fromHeader(request('/'), manifest)).toEqual({
      vary: ['x-my-locale'],
    });
  });

  it.each([
    ['fr-CA,fr;q=0.9,en;q=0.8', 'fr-CA'],
    ['de;q=1,es;q=0.5,fr;q=0.7', 'fr'],
    ['fr-BE', 'fr'],
    ['es-419;q=0.9, fr-CA;q=0.1', 'es'],
    ['fr;q=0, en;q=0.1', 'en'],
    ['*', undefined],
    ['de, ja', undefined],
    ['fr;q=abc, es', 'es'],
    [`${'de,'.repeat(40)}fr`, undefined],
  ])('fromAcceptLanguage(%j) is %j', (header, locale) => {
    expect(
      fromAcceptLanguage(request('/', { 'accept-language': header }), manifest)
    ).toEqual({
      ...(locale === undefined ? {} : { locale }),
      vary: ['Accept-Language'],
    });
  });

  it('chains resolvers and varies only on resolvers consulted', () => {
    const chain = resolveLocaleChain(
      fromPathPrefix,
      fromCookie,
      fromHeader,
      fromAcceptLanguage
    );
    const headers = {
      cookie: 'my_locale=es',
      'x-my-locale': 'fr',
      'accept-language': 'fr-CA',
    };
    expect(chain(request('/fr-CA/x', headers), manifest)).toEqual({
      locale: 'fr-CA',
    });
    expect(chain(request('/x', headers), manifest)).toEqual({
      locale: 'es',
      vary: ['Cookie'],
    });
    expect(chain(request('/x', { ...headers, cookie: '' }), manifest)).toEqual({
      locale: 'fr',
      vary: ['Cookie', 'x-my-locale'],
    });
    expect(
      chain(request('/x', { 'accept-language': 'fr-CA' }), manifest)
    ).toEqual({
      locale: 'fr-CA',
      vary: ['Cookie', 'x-my-locale', 'Accept-Language'],
    });
    expect(chain(request('/x'), manifest)).toEqual({
      vary: ['Cookie', 'x-my-locale', 'Accept-Language'],
    });
  });

  it('accepts custom resolvers and skips unknown locales', () => {
    const custom = vi.fn(() => 'FR');
    const unknown = vi.fn(() => ({ locale: 'de', vary: ['cookie'] }));
    const never = vi.fn(() => 'es');
    const chain = resolveLocaleChain(unknown, fromCookie, custom, never);
    expect(chain(request('/'), manifest)).toEqual({
      locale: 'fr',
      vary: ['cookie'],
    });
    expect(never).not.toHaveBeenCalled();
    expect(resolveLocaleChain(() => undefined)(request('/'), manifest)).toEqual(
      {}
    );
  });

  it.each([
    ['path', { path: '/es/x', cookie: 'my_locale=fr' }, { locale: 'es' }],
    [
      'path',
      { path: '/x', cookie: 'my_locale=fr' },
      { locale: 'fr', vary: ['Cookie'] },
    ],
    [
      'cookie',
      { path: '/es/x', cookie: 'my_locale=fr' },
      { locale: 'fr', vary: ['Cookie'] },
    ],
    [
      'cookie',
      { path: '/x', acceptLanguage: 'es' },
      { locale: 'es', vary: ['Cookie', 'Accept-Language'] },
    ],
    [
      'header',
      { path: '/x', header: 'fr', cookie: 'my_locale=es' },
      { locale: 'fr', vary: ['x-my-locale'] },
    ],
    ['custom', { path: '/es/x', cookie: 'my_locale=fr', header: 'fr' }, {}],
  ] as const)(
    'createDefaultLocaleResolver maps %s routing',
    (routing, input, expected) => {
      const routed = defineManifest(
        reloadInput({
          routing,
          cookieName: 'my_locale',
          localeHeader: 'x-my-locale',
        })
      );
      const headers: Record<string, string> = {};
      if ('cookie' in input) headers.cookie = input.cookie;
      if ('header' in input) headers['x-my-locale'] = input.header;
      if ('acceptLanguage' in input) {
        headers['accept-language'] = input.acceptLanguage;
      }
      expect(
        createDefaultLocaleResolver(routed)(
          request(input.path, headers),
          routed
        )
      ).toEqual(expected);
    }
  );
});
