import { describe, expect, it } from 'vitest';
import {
  createDefaultLocaleResolver,
  DEFAULT_CHUNK_PREFIX,
  DEFAULT_COOKIE_NAME,
  DEFAULT_HEADER_DECLARATION,
  DEFAULT_HEADERS_PREFIX,
  DEFAULT_LIVE_SWITCH_CALLEE,
  DEFAULT_LIVE_SWITCH_MAX_BATCH,
  DEFAULT_SWITCH_PATH,
  defineManifest,
  fromAcceptLanguage,
  fromCookie,
  fromHeader,
  fromPathPrefix,
  isI18nDisabled,
  manifestFromStore,
  MemoryAssetStore,
  resolveLocaleChain,
} from '../../index.js';

describe('defineManifest & manifestFromStore', () => {
  it('fills canonical defaults and deduplicates locales', () => {
    const m = defineManifest({
      defaultLocale: 'en',
      locales: ['en', 'es', 'en'],
      chunks: {},
    });
    expect(m).toMatchObject({
      version: 1,
      defaultLocale: 'en',
      locales: ['en', 'es'],
      chunkPrefix: DEFAULT_CHUNK_PREFIX,
      headersPrefix: DEFAULT_HEADERS_PREFIX,
      headerDeclaration: DEFAULT_HEADER_DECLARATION,
      cookieName: DEFAULT_COOKIE_NAME,
      enableI18nCookieName: null,
      liveSwitch: {
        callee: DEFAULT_LIVE_SWITCH_CALLEE,
        switchPath: DEFAULT_SWITCH_PATH,
        maxBatch: DEFAULT_LIVE_SWITCH_MAX_BATCH,
      },
      documents: {},
      chunks: {},
      publicAssets: [],
    });

    const withAssets = defineManifest({
      defaultLocale: 'en',
      locales: ['en', 'es'],
      chunks: {},
      publicAssets: ['/assets/logo.svg', '/assets/logo.svg'],
    });
    expect(withAssets.publicAssets).toEqual(['/assets/logo.svg']);
  });

  it('rejects invalid paths, identifiers, collisions, duplicates, and prototype keys', () => {
    const base = {
      defaultLocale: 'en',
      locales: ['en', 'es'],
      chunks: {},
    };
    expect(() => defineManifest({ ...base, locales: [] })).toThrow();
    expect(() => defineManifest({ ...base, locales: ['es'] })).toThrow();
    expect(() => defineManifest({ ...base, chunkPrefix: '/_gt/' })).toThrow();
    expect(() => defineManifest({ ...base, chunkPrefix: '/../gt' })).toThrow();
    expect(() => defineManifest({ ...base, headersPrefix: '/_gt' })).toThrow();
    expect(() =>
      defineManifest({
        ...base,
        headersPrefix: '/_gt',
        chunkPrefix: '/_gt/chunks',
      })
    ).toThrow();
    expect(() =>
      defineManifest({ ...base, liveSwitch: { switchPath: '/_gt/headers' } })
    ).toThrow();
    expect(() =>
      defineManifest({
        ...base,
        liveSwitch: { switchPath: '/_gt/headers/switch' },
      })
    ).toThrow();
    expect(() =>
      defineManifest({
        ...base,
        headersPrefix: '/_gt/switch/headers',
        liveSwitch: { switchPath: '/_gt/switch' },
      })
    ).toThrow();
    expect(() =>
      defineManifest({ ...base, liveSwitch: { callee: 'return' } })
    ).toThrow();
    expect(() =>
      defineManifest({ ...base, liveSwitch: { callee: '1bad' } })
    ).toThrow();
    expect(() =>
      defineManifest({ ...base, liveSwitch: { maxBatch: 0 } })
    ).toThrow();
    expect(() =>
      defineManifest({ ...base, headerDeclaration: 'eval(' })
    ).toThrow();
    expect(() =>
      defineManifest({ ...base, cookieName: 'bad cookie' })
    ).toThrow();
    expect(() =>
      defineManifest({
        ...base,
        documents: { de: '/index.de.html' },
      })
    ).toThrow();
    expect(() =>
      defineManifest({
        ...base,
        publicAssets: ['../secret.svg'],
      })
    ).toThrow();
    expect(() =>
      defineManifest({
        ...base,
        publicAssets: ['/_gt/headers/manifest.json'],
      })
    ).toThrow();
    expect(() =>
      defineManifest({
        ...base,
        chunks: {
          '/a.js': {
            id: 'a',
            slots: 1,
            locales: {
              es: { hash: 'es111111', headerFile: '/private/es/a.json' },
            },
          },
        },
        publicAssets: ['/private/es/a.json'],
      })
    ).toThrow();
    expect(() =>
      defineManifest({
        ...base,
        chunks: {
          '/a.js': { id: 'dup', slots: 1, locales: {} },
          '/b.js': { id: 'dup', slots: 1, locales: {} },
        },
      })
    ).toThrow();
    expect(() =>
      defineManifest({
        ...base,
        chunks: {
          '/a.js': {
            id: 'a',
            slots: 1,
            locales: {
              es: { hash: 'bad', headerFile: '/_gt/headers/es/a.json' },
            },
          },
        },
      })
    ).toThrow();
    expect(() =>
      defineManifest({
        ...base,
        chunks: JSON.parse('{"__proto__":{"id":"p","slots":0,"locales":{}}}'),
      })
    ).toThrow();
  });

  it('loads and validates manifests from an AssetStore', async () => {
    const store = new MemoryAssetStore({
      '/_gt/headers/manifest.json': JSON.stringify({
        defaultLocale: 'en',
        locales: ['en', 'es'],
        chunks: {},
      }),
      '/bad.json': '{invalid',
    });
    const loaded = await manifestFromStore(store);
    expect(loaded.defaultLocale).toBe('en');
    await expect(manifestFromStore(store, '/missing.json')).rejects.toThrow();
    await expect(manifestFromStore(store, '/bad.json')).rejects.toThrow();
  });
});

describe('locale resolvers', () => {
  const manifest = defineManifest({
    defaultLocale: 'en',
    locales: ['en', 'es', 'pt-BR', 'fr'],
    cookieName: 'gt_locale',
    enableI18nCookieName: 'gt_enable_i18n',
    chunks: {},
  });

  it('resolves from cookie, header, and path prefix', () => {
    const req = new Request('https://example.com/pt-br/dashboard', {
      headers: {
        cookie: 'other=1; gt_locale="es"',
        'x-gt-locale': 'fr',
      },
    });
    expect(fromCookie(req, manifest)).toEqual({
      locale: 'es',
      vary: ['Cookie'],
    });
    expect(fromHeader(req, manifest)).toEqual({
      locale: 'fr',
      vary: ['x-gt-locale'],
    });
    expect(fromPathPrefix(req, manifest)).toEqual({ locale: 'pt-BR' });
  });

  it('parses Accept-Language with q-weights, language fallback, and 32-entry cap', () => {
    const weighted = new Request('https://example.com/', {
      headers: {
        'accept-language': 'de;q=0.9, fr-CA;q=0.8, es;q=0, pt-BR;q=0.95',
      },
    });
    expect(fromAcceptLanguage(weighted, manifest)).toEqual({
      locale: 'pt-BR',
      vary: ['Accept-Language'],
    });

    const fallback = new Request('https://example.com/', {
      headers: { 'accept-language': 'fr-CA;q=0.8, invalid;q=bad' },
    });
    expect(fromAcceptLanguage(fallback, manifest)).toEqual({
      locale: 'fr',
      vary: ['Accept-Language'],
    });

    const capped = new Request('https://example.com/', {
      headers: {
        'accept-language': `${Array.from({ length: 32 }, (_, i) => `xx-${i}`).join(', ')}, es`,
      },
    });
    expect(fromAcceptLanguage(capped, manifest)).toEqual({
      vary: ['Accept-Language'],
    });
  });

  it('chains resolvers and records Vary only for consulted resolvers', () => {
    const resolver = createDefaultLocaleResolver();
    const withCookie = new Request('https://example.com/', {
      headers: { cookie: 'gt_locale=es', 'accept-language': 'fr' },
    });
    expect(resolver(withCookie, manifest)).toEqual({
      locale: 'es',
      vary: ['Cookie'],
    });

    const fallbackToHeader = new Request('https://example.com/', {
      headers: { 'accept-language': 'fr' },
    });
    expect(resolver(fallbackToHeader, manifest)).toEqual({
      locale: 'fr',
      vary: ['Cookie', 'Accept-Language'],
    });

    const customChain = resolveLocaleChain(
      fromPathPrefix,
      (req, m) => fromHeader(req, m, 'x-edge-loc'),
      fromCookie
    );
    expect(
      customChain(
        new Request('https://example.com/fr/home', {
          headers: { cookie: 'gt_locale=es' },
        }),
        manifest
      )
    ).toEqual({ locale: 'fr' });
  });

  it('uses generaltranslation.locale as the default cookie name and preserves script in Accept-Language', () => {
    expect(DEFAULT_COOKIE_NAME).toBe('generaltranslation.locale');
    const scriptManifest = defineManifest({
      defaultLocale: 'en',
      locales: ['en', 'zh-Hans', 'zh-Hant', 'en-GB'],
      chunks: {},
    });

    const cookieReq = new Request('https://example.com/', {
      headers: {
        cookie: 'generaltranslation.locale=zh-Hant',
        'accept-language': 'en-US,en;q=0.9',
      },
    });
    expect(createDefaultLocaleResolver()(cookieReq, scriptManifest)).toEqual({
      locale: 'zh-Hant',
      vary: ['Cookie'],
    });

    expect(
      fromAcceptLanguage(
        new Request('https://example.com/', {
          headers: { 'accept-language': 'zh-Hant-TW,en;q=0.8' },
        }),
        scriptManifest
      )
    ).toEqual({ locale: 'zh-Hant', vary: ['Accept-Language'] });

    expect(
      fromAcceptLanguage(
        new Request('https://example.com/', {
          headers: { 'accept-language': 'zh-TW,en;q=0.8' },
        }),
        scriptManifest
      )
    ).toEqual({ locale: 'zh-Hant', vary: ['Accept-Language'] });

    expect(
      fromAcceptLanguage(
        new Request('https://example.com/', {
          headers: { 'accept-language': 'zh-CN,en;q=0.8' },
        }),
        scriptManifest
      )
    ).toEqual({ locale: 'zh-Hans', vary: ['Accept-Language'] });

    expect(
      fromAcceptLanguage(
        new Request('https://example.com/', {
          headers: { 'accept-language': 'en-GB-oxendict' },
        }),
        scriptManifest
      )
    ).toEqual({ locale: 'en-GB', vary: ['Accept-Language'] });
  });

  it('detects enableI18nCookieName=false', () => {
    expect(
      isI18nDisabled(
        new Request('https://example.com/', {
          headers: { cookie: 'gt_enable_i18n=false' },
        }),
        manifest
      )
    ).toBe(true);
    expect(
      isI18nDisabled(
        new Request('https://example.com/', {
          headers: { cookie: 'gt_enable_i18n=true' },
        }),
        manifest
      )
    ).toBe(false);
  });
});
