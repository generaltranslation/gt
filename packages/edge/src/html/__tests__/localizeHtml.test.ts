import { runInNewContext } from 'node:vm';
import {
  brotliCompressSync,
  constants as zlibConstants,
  createBrotliCompress,
} from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import {
  APP,
  LAZY,
  SSR_DOCUMENT,
  VENDOR,
  byteStream,
  htmlResponse,
  localized,
  manifest,
} from '../../adapters/__tests__/spliceFixture';
import { DEFAULT_COOKIE_NAME } from '../../core/constants';
import { fromAcceptLanguage, fromCookie } from '../../locale/resolveLocale';
import { defineManifest } from '../../manifest/manifest';
import {
  localizeAssetUrl,
  localizeDocumentResponse,
  rewriteSsrAssetTags,
  wrapHtmlResponse,
} from '../localizeHtml';

const ORIGIN = 'https://app.example';
const validated = defineManifest(manifest);
const LOCALIZED_DOCUMENT = SSR_DOCUMENT.replaceAll(
  `"${APP}"`,
  `"${localized(APP)}"`
)
  .replaceAll(`"${LAZY}"`, `"${localized(LAZY)}"`)
  .replaceAll(`"${VENDOR}"`, `"${localized(VENDOR)}"`);

/** A body split into the given pieces. */
function piecesStream(pieces: readonly string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let index = 0;
  return new ReadableStream({
    pull(controller) {
      if (index >= pieces.length) controller.close();
      else controller.enqueue(encoder.encode(pieces[index++]));
    },
  });
}

function streamed(body: ReadableStream<Uint8Array>): Response {
  return wrapHtmlResponse(
    new Response(body, { headers: { 'content-type': 'text/html' } }),
    validated,
    'fr'
  );
}

describe('localizeAssetUrl', () => {
  it.each([
    [APP, localized(APP)],
    [`${VENDOR}?v=1`, `${localized(VENDOR)}?v=1`],
    ['/assets/app-abc123.css', '/assets/app-abc123.css'],
  ])('localizes %s', (assetPath, expected) => {
    expect(localizeAssetUrl(validated, 'fr', assetPath)).toBe(expected);
  });

  it('localizes URLs under a Vite base', () => {
    expect(
      localizeAssetUrl(validated, 'fr', '/app/assets/app-abc123.js', {
        base: '/app/',
      })
    ).toBe(localized(APP));
  });

  it('keeps the default locale and unknown locales on the default chunks', () => {
    expect(rewriteSsrAssetTags(SSR_DOCUMENT, validated, 'en')).toBe(
      SSR_DOCUMENT
    );
    expect(localizeAssetUrl(validated, 'de', APP)).toBe(APP);
  });
});

describe('wrapHtmlResponse', () => {
  const query = `?${'q'.repeat(3000)}`;
  const longDocument = `<script type="module" src="${APP}${query}"></script>`;
  const longLocalized = `<script type="module" src="${localized(APP)}${query}"></script>`;

  it.each([
    ['one byte at a time', () => byteStream(SSR_DOCUMENT), LOCALIZED_DOCUMENT],
    [
      'a 3000-character query split between pieces',
      () =>
        piecesStream([
          longDocument.slice(0, 40),
          longDocument.slice(40, 1500),
          longDocument.slice(1500),
        ]),
      longLocalized,
    ],
    [
      'a 3000-character query one byte at a time',
      () => byteStream(longDocument),
      longLocalized,
    ],
  ])('rewrites a document streamed %s', async (_name, body, expected) => {
    expect(await streamed(body()).text()).toBe(expected);
  });

  it('rewrites the strings of inlined script state and leaves other quoted text alone', async () => {
    const html = `<p title='don"t'>It's "${APP} here"</p><script>window.__STATE__={"preloads":["${LAZY}",'${VENDOR}#x',\`${APP}\`],"note":"/assets/app-abc123.js.map","raw":"\\"${APP}\\""}</script>`;
    const expected = html
      .replace(`["${LAZY}"`, `["${localized(LAZY)}"`)
      .replace(`'${VENDOR}#x'`, `'${localized(VENDOR)}#x'`)
      .replace(`\`${APP}\``, `\`${localized(APP)}\``);

    expect(rewriteSsrAssetTags(html, validated, 'fr')).toBe(expected);
    expect(await streamed(byteStream(html)).text()).toBe(expected);
  });
});

describe('localizeDocumentResponse', () => {
  const request = (pathname: string, headers?: HeadersInit) =>
    new Request(`${ORIGIN}${pathname}`, { headers });

  it.each([
    ['fr', `${DEFAULT_COOKIE_NAME}=fr`, LOCALIZED_DOCUMENT],
    ['en', `${DEFAULT_COOKIE_NAME}=en`, SSR_DOCUMENT],
    ['no cookie', '', SSR_DOCUMENT],
  ])(
    'adds the Vary of a cookie resolver to a %s document',
    async (_name, cookie, expected) => {
      const response = localizeDocumentResponse(
        request('/about', { cookie }),
        htmlResponse(SSR_DOCUMENT, { vary: 'Accept-Encoding' }),
        validated,
        { resolveLocale: fromCookie }
      );

      expect(response.headers.get('vary')).toBe('Accept-Encoding, Cookie');
      expect(await response.text()).toBe(expected);
    }
  );

  it.each(['/fr/about', '/about'])(
    'adds no Vary to the path-routed document %s',
    (pathname) => {
      const response = localizeDocumentResponse(
        request(pathname),
        htmlResponse(SSR_DOCUMENT),
        validated
      );

      expect(response.headers.get('vary')).toBeNull();
    }
  );

  it.each([
    ['/app/fr/about', LOCALIZED_DOCUMENT],
    ['/app/fr', LOCALIZED_DOCUMENT],
    ['/app/about', SSR_DOCUMENT],
    ['/app', SSR_DOCUMENT],
  ])(
    'reads the locale of %s under the base /app/',
    async (pathname, expected) => {
      const response = localizeDocumentResponse(
        request(pathname),
        htmlResponse(SSR_DOCUMENT),
        validated,
        { base: '/app/' }
      );

      expect(await response.text()).toBe(expected);
    }
  );

  it.each([
    [
      'leaves a document whose request turned i18n off on the default chunks, privately',
      '/fr/about',
      'gt-enable-i18n=false',
      'Accept-Encoding',
      SSR_DOCUMENT,
      'Accept-Encoding, Cookie',
      'private, no-store',
    ],
    [
      'localizes a document whose request keeps i18n on, varying by Cookie',
      '/fr/about',
      'gt-enable-i18n=true',
      'Accept-Encoding',
      LOCALIZED_DOCUMENT,
      'Accept-Encoding, Cookie',
      'no-cache',
    ],
    [
      'varies a default-locale document by Cookie',
      '/about',
      '',
      'Accept-Encoding',
      SSR_DOCUMENT,
      'Accept-Encoding, Cookie',
      'no-cache',
    ],
    [
      'adds no second Cookie to a Vary that names it',
      '/fr/about',
      '',
      'accept-encoding, cookie',
      LOCALIZED_DOCUMENT,
      'accept-encoding, cookie',
      'no-cache',
    ],
  ])(
    'with an enable-i18n cookie, %s',
    async (
      _name,
      pathname,
      cookie,
      vary,
      expected,
      expectedVary,
      cacheControl
    ) => {
      const response = localizeDocumentResponse(
        request(pathname, { cookie }),
        htmlResponse(SSR_DOCUMENT, { vary, 'cache-control': 'no-cache' }),
        defineManifest({ ...manifest, enableI18nCookieName: 'gt-enable-i18n' })
      );

      expect(response.headers.get('vary')).toBe(expectedVary);
      expect(response.headers.get('cache-control')).toBe(cacheControl);
      expect(await response.text()).toBe(expected);
    }
  );

  it.each([
    [
      'a zstd-compressed',
      'GET',
      'gt-enable-i18n=true',
      'Accept-Encoding, Cookie',
      'public, max-age=300',
    ],
    [
      'a zstd-compressed',
      'GET',
      'gt-enable-i18n=false',
      'Accept-Encoding, Cookie',
      'private, no-store',
    ],
    ['a HEAD', 'HEAD', 'gt-enable-i18n=true', 'Cookie', 'public, max-age=300'],
    ['a HEAD', 'HEAD', 'gt-enable-i18n=false', 'Cookie', 'private, no-store'],
  ])(
    'with an enable-i18n cookie, gives %s %s document with %s its cookie headers, leaving its body',
    async (_name, method, cookie, expectedVary, cacheControl) => {
      const compressed = method === 'GET';
      const body = compressed ? new Uint8Array([0x28, 0xb5, 0x2f, 0xfd]) : null;
      const response = localizeDocumentResponse(
        new Request(`${ORIGIN}/fr/about`, { method, headers: { cookie } }),
        new Response(body, {
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'public, max-age=300',
            ...(compressed && {
              'content-encoding': 'zstd',
              vary: 'Accept-Encoding',
              'content-length': '4',
            }),
          },
        }),
        defineManifest({ ...manifest, enableI18nCookieName: 'gt-enable-i18n' })
      );

      expect(response.headers.get('vary')).toBe(expectedVary);
      expect(response.headers.get('cache-control')).toBe(cacheControl);
      if (compressed) {
        expect(response.headers.get('content-encoding')).toBe('zstd');
        expect(response.headers.get('content-length')).toBe('4');
        expect(new Uint8Array(await response.arrayBuffer())).toEqual(body);
      } else {
        expect(response.body).toBeNull();
      }
    }
  );

  it('leaves an unsupported compressed document alone without an enable-i18n cookie', () => {
    const original = new Response(new Uint8Array([0x28, 0xb5, 0x2f, 0xfd]), {
      headers: { 'content-type': 'text/html', 'content-encoding': 'zstd' },
    });

    expect(
      localizeDocumentResponse(request('/fr/about'), original, validated)
    ).toBe(original);
  });

  it('passes canonical encoding to decodedBody callback once and falls back to auto-detection on undefined', async () => {
    const seen: Array<'gzip' | 'deflate' | 'br'> = [];
    const decodedBody = vi.fn(
      (_res: Response, encoding: 'gzip' | 'deflate' | 'br') => {
        seen.push(encoding);
        if (encoding === 'br') return true;
        return undefined;
      }
    );

    const brRes = localizeDocumentResponse(
      request('/fr/about'),
      new Response(SSR_DOCUMENT, {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'content-encoding': 'br',
        },
      }),
      validated,
      { decodedBody }
    );
    expect(brRes.headers.get('content-encoding')).toBeNull();
    expect(await brRes.text()).toBe(LOCALIZED_DOCUMENT);

    const xGzipFetched = new Response(SSR_DOCUMENT, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'content-encoding': 'x-gzip',
      },
    });
    Object.defineProperty(xGzipFetched, 'url', {
      value: `${ORIGIN}/fr/about`,
    });
    const xGzipRes = localizeDocumentResponse(
      request('/fr/about'),
      xGzipFetched,
      validated,
      { decodedBody }
    );
    expect(xGzipRes.headers.get('content-encoding')).toBeNull();
    expect(await xGzipRes.text()).toBe(LOCALIZED_DOCUMENT);

    expect(decodedBody).toHaveBeenCalledTimes(2);
    expect(seen).toEqual(['br', 'gzip']);
  });

  it('falls back cleanly on platforms whose DecompressionStream lacks brotli support', () => {
    const RealDecompressionStream = globalThis.DecompressionStream;
    class NoBrotliDecompressionStream extends RealDecompressionStream {
      constructor(format: CompressionFormat) {
        if ((format as string) === 'brotli') {
          throw new TypeError('brotli unsupported');
        }
        super(format);
      }
    }
    vi.stubGlobal('DecompressionStream', NoBrotliDecompressionStream);
    try {
      const original = new Response(new Uint8Array([0x0b, 0x00]), {
        headers: { 'content-type': 'text/html', 'content-encoding': 'br' },
      });
      const onError = vi.fn();
      const isolatedManifest = defineManifest({
        ...manifest,
        liveSwitch: {},
        chunks: {
          [APP]: {
            id: APP_ID,
            slots: 1,
            locales: {
              en: {
                hash: 'enlocale01',
                headerFile: '/_gt-headers/en/apphead01.json',
              },
              fr: {
                hash: 'frlocale01',
                headerFile: '/_gt-headers/fr/apphead01.json',
              },
            },
          },
        },
      });

      expect(
        localizeDocumentResponse(
          request('/fr/about'),
          original,
          isolatedManifest,
          { onError }
        )
      ).toBe(original);
      expect(
        localizeDocumentResponse(
          request('/fr/about'),
          original,
          isolatedManifest,
          { onError }
        )
      ).toBe(original);
      expect(onError).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('leaves a locale whose chunks do not share one hash on the default chunks, and says so once', async () => {
    const chunkHashes = defineManifest({
      ...manifest,
      chunks: {
        ...manifest.chunks,
        [LAZY]: {
          locales: {
            fr: { hash: 'frlazy0002', headerFile: '/_gt-headers/fr/lazy.json' },
          },
        },
      },
      passthroughChunks: [],
    });
    const onError = vi.fn();
    const localize = () =>
      localizeDocumentResponse(
        request('/fr/about'),
        htmlResponse(SSR_DOCUMENT),
        chunkHashes,
        { onError }
      );

    expect(await localize().text()).toBe(SSR_DOCUMENT);
    expect(await localize().text()).toBe(SSR_DOCUMENT);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(String(onError.mock.calls[0][0])).toContain(
      "hashStrategy: 'locale'"
    );
  });
});

const APP_ID = 'appLayout01';
const LAZY_ID = 'lazyLayout2';

const liveManifest = defineManifest({
  ...manifest,
  liveSwitch: {},
  chunks: {
    [APP]: {
      id: APP_ID,
      slots: 1,
      locales: {
        en: {
          hash: 'enlocale01',
          headerFile: '/_gt-headers/en/apphead01.json',
        },
        fr: {
          hash: 'frlocale01',
          headerFile: '/_gt-headers/fr/apphead01.json',
        },
      },
    },
    [LAZY]: {
      id: LAZY_ID,
      slots: 1,
      locales: {
        en: {
          hash: 'enlocale01',
          headerFile: '/_gt-headers/en/lazyhead1.json',
        },
        fr: {
          hash: 'frlocale01',
          headerFile: '/_gt-headers/fr/lazyhead1.json',
        },
      },
    },
  },
});

type LiveRuntimeApi = {
  s: (nextLocale: string) => Promise<void>;
  e: (enabled: boolean) => void;
  r: (state: { locale: string; enableI18n?: boolean }) => Promise<void> | void;
  o: (fn: () => void) => () => void;
  u: (listener: () => void) => () => void;
  v: () => number;
  l: () => string | undefined;
  g: () => boolean | undefined;
};

type LiveCallee = ((
  id: string,
  locale: string,
  arr: unknown[]
) => unknown[]) & {
  i: <T>(load: () => Promise<T>, ids: string[]) => Promise<T>;
};

function extractInjectedScript(html: string): {
  tag: string;
  code: string;
  index: number;
} {
  let cursor = 0;
  let first: { tag: string; code: string; index: number } | null = null;
  while (cursor < html.length) {
    const start = html.indexOf('<script', cursor);
    if (start === -1) break;
    const openEnd = html.indexOf('>', start);
    const close = html.indexOf('</script>', openEnd);
    expect(close).toBeGreaterThan(openEnd);
    const entry = {
      tag: html.slice(start, openEnd + 1),
      code: html.slice(openEnd + 1, close),
      index: start,
    };
    if (first === null) first = entry;
    if (entry.code.includes('__gtLive={')) return entry;
    cursor = close + '</script>'.length;
  }
  expect(first).not.toBeNull();
  return first!;
}

function evalLiveScript(
  html: string,
  fetchImpl: (url: string) => Promise<Response>,
  options:
    | string
    | { callee?: string; cookie?: string; initialLang?: string } = {}
) {
  const opts = typeof options === 'string' ? { callee: options } : options;
  const callee = opts.callee ?? '__gtM';
  const { code } = extractInjectedScript(html);
  const reload = vi.fn();
  const documentElement = { lang: opts.initialLang ?? 'en' };
  const doc: { documentElement: { lang: string }; cookie: string } = {
    documentElement,
    cookie: opts.cookie ?? '',
  };
  const fetchSpy = vi.fn(fetchImpl);
  const win: Record<string, unknown> = {
    fetch: fetchSpy,
    location: { reload, pathname: '/', search: '', hash: '', assign: vi.fn() },
    document: doc,
  };
  runInNewContext(code, {
    window: win,
    document: doc,
    location: win.location,
    fetch: fetchSpy,
    encodeURIComponent,
    decodeURIComponent,
    Promise,
    Set,
    Object,
    Array,
    Error,
    String,
    Boolean,
  });
  return {
    M: win[callee] as LiveCallee,
    live: win.__gtLive as LiveRuntimeApi,
    fetchSpy,
    reload,
    documentElement,
    doc,
    win,
  };
}

describe('liveSwitch HTML injection', () => {
  const request = (pathname: string, headers?: HeadersInit) =>
    new Request(`${ORIGIN}${pathname}`, { headers });

  it('does not inject when manifest.liveSwitch is null', async () => {
    expect(rewriteSsrAssetTags(SSR_DOCUMENT, validated, 'en')).toBe(
      SSR_DOCUMENT
    );
    expect(rewriteSsrAssetTags(SSR_DOCUMENT, validated, 'fr')).toBe(
      LOCALIZED_DOCUMENT
    );
    const res = localizeDocumentResponse(
      request('/about'),
      htmlResponse(SSR_DOCUMENT),
      validated
    );
    expect(await res.text()).toBe(SSR_DOCUMENT);
  });

  it('injects the live-switch script right after <head> for defaultLocale, target locale, and i18n-disabled documents', async () => {
    const withCookie = defineManifest({
      ...liveManifest,
      enableI18nCookieName: 'gt-enable-i18n',
    });

    const defaultRes = localizeDocumentResponse(
      request('/about'),
      htmlResponse(SSR_DOCUMENT),
      withCookie
    );
    const defaultHtml = await defaultRes.text();
    expect(defaultHtml).toContain(`src="${APP}"`);
    expect(defaultHtml).toContain('<head><script>');
    expect(defaultHtml.indexOf('__gtLive')).toBeLessThan(
      defaultHtml.indexOf('<script type="module"')
    );
    expect(defaultRes.headers.get('content-length')).toBeNull();
    expect(defaultRes.headers.get('vary')).toBe('Cookie');

    const localizedRes = localizeDocumentResponse(
      request('/fr/about'),
      htmlResponse(SSR_DOCUMENT),
      withCookie
    );
    const localizedHtml = await localizedRes.text();
    expect(localizedHtml).toContain(`src="${localized(APP)}"`);
    expect(localizedHtml).toContain('<head><script>');
    expect(localizedHtml).toContain('"fr"');

    const disabledRes = localizeDocumentResponse(
      request('/fr/about', { cookie: 'gt-enable-i18n=false' }),
      htmlResponse(SSR_DOCUMENT),
      withCookie
    );
    const disabledHtml = await disabledRes.text();
    expect(disabledHtml).toContain(`src="${APP}"`);
    expect(disabledHtml).toContain('<head><script>');
    expect(disabledRes.headers.get('cache-control')).toBe('private, no-store');
    expect(disabledRes.headers.get('vary')).toBe('Cookie');
  });

  it('still injects into a locale whose chunks do not share one hash', async () => {
    const mixed = defineManifest({
      ...liveManifest,
      chunks: {
        ...liveManifest.chunks,
        [LAZY]: {
          id: LAZY_ID,
          slots: 1,
          locales: {
            en: { hash: 'enlazy0002', headerFile: '/_gt-headers/en/lazy.json' },
            fr: { hash: 'frlazy0002', headerFile: '/_gt-headers/fr/lazy.json' },
          },
        },
      },
      passthroughChunks: [],
    });
    const onError = vi.fn();
    const res = localizeDocumentResponse(
      request('/fr/about'),
      htmlResponse(SSR_DOCUMENT),
      mixed,
      { onError }
    );
    const html = await res.text();
    expect(html).toContain(`src="${APP}"`);
    expect(html).toContain('<head><script>');
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('injects before the first <script> when there is no <head>', async () => {
    const fragment = `<div id="app"></div><script type="module" src="${APP}"></script>`;
    const rewritten = rewriteSsrAssetTags(fragment, liveManifest, 'en');
    expect(rewritten.startsWith('<div id="app"></div><script>')).toBe(true);
    expect(rewritten.indexOf('__gtLive')).toBeLessThan(
      rewritten.indexOf(`<script type="module" src="${APP}"`)
    );

    const streamedRes = wrapHtmlResponse(
      new Response(byteStream(fragment), {
        headers: { 'content-type': 'text/html' },
      }),
      liveManifest,
      'en'
    );
    expect(await streamedRes.text()).toBe(rewritten);
  });

  it('handles <head> with attributes, comments, and split stream chunks byte by byte', async () => {
    const html = `<!doctype html><!-- <head><script nonce="fake"></script> --><html><HEAD data-x="a>b"><style>/* </head> */</style><script nonce="stream-nonce" type="module" src="${APP}"></script></HEAD><body>hi</body></html>`;
    const sync = rewriteSsrAssetTags(html, liveManifest, 'fr');
    const streamedRes = wrapHtmlResponse(
      new Response(byteStream(html), {
        headers: { 'content-type': 'text/html' },
      }),
      liveManifest,
      'fr'
    );
    const streamedHtml = await streamedRes.text();

    expect(streamedHtml).toBe(sync);
    expect(streamedHtml).toContain(
      '<HEAD data-x="a>b"><script nonce="stream-nonce">'
    );
    expect(streamedHtml).toContain(`src="${localized(APP)}"`);
  });

  it('copies CSP nonce from body script or explicit options.cspNonce with escaping', () => {
    const bodyNonceHtml = `<html><head><title>App</title></head><body><script data-nonce="ignore" nonce='body-n1' type="module" src="${APP}"></script></body></html>`;
    const withBodyNonce = rewriteSsrAssetTags(
      bodyNonceHtml,
      liveManifest,
      'en'
    );
    expect(withBodyNonce).toContain('<head><script nonce="body-n1">');

    const withExplicit = rewriteSsrAssetTags(
      bodyNonceHtml,
      liveManifest,
      'en',
      { cspNonce: 'a"b<c>&d' }
    );
    expect(withExplicit).toContain(
      '<head><script nonce="a&quot;b&lt;c&gt;&amp;d">'
    );
  });

  it('preserves body CSP nonce when stream splits right after </head> or mid-<script> tag', async () => {
    const html = `<!doctype html><html><head><title>App</title></head><body><div id="root"></div><script type="module" nonce="pageNonce" src="${APP}"></script></body></html>`;
    const expected = rewriteSsrAssetTags(html, liveManifest, 'fr');
    expect(expected).toContain('<head><script nonce="pageNonce">');
    expect(expected).toContain(`src="${localized(APP)}"`);

    const splitAfterHead = html.indexOf('</head>') + '</head>'.length;
    const afterHeadRes = wrapHtmlResponse(
      new Response(
        piecesStream([
          html.slice(0, splitAfterHead),
          html.slice(splitAfterHead),
        ]),
        { headers: { 'content-type': 'text/html' } }
      ),
      liveManifest,
      'fr'
    );
    expect(await afterHeadRes.text()).toBe(expected);

    const splitMidNonce = html.indexOf('pageNonce') + 4;
    const midNonceRes = wrapHtmlResponse(
      new Response(
        piecesStream([
          html.slice(0, splitAfterHead),
          html.slice(splitAfterHead, splitMidNonce),
          html.slice(splitMidNonce),
        ]),
        { headers: { 'content-type': 'text/html' } }
      ),
      liveManifest,
      'fr'
    );
    expect(await midNonceRes.text()).toBe(expected);

    const byteByByteRes = wrapHtmlResponse(
      new Response(byteStream(html), {
        headers: { 'content-type': 'text/html' },
      }),
      liveManifest,
      'fr'
    );
    expect(await byteByByteRes.text()).toBe(expected);
  });

  it('bounds streaming buffer when no script arrives within 64 KB', async () => {
    const padding = 'x'.repeat(70000);
    const res = wrapHtmlResponse(
      new Response(
        piecesStream([
          '<!doctype html><html><head><title>App</title></head>',
          `<body><div>${padding}</div>`,
          `<script type="module" nonce="lateNonce" src="${APP}"></script></body></html>`,
        ]),
        { headers: { 'content-type': 'text/html' } }
      ),
      liveManifest,
      'en'
    );
    const output = await res.text();
    expect(output).toContain('<head><script>');
    expect(output).toContain(padding);
  });

  it('replaces an existing live-switch bootstrap script instead of injecting a second copy', () => {
    const compilerBootstrapped = `<!doctype html><html><head><script type="importmap">{"imports":{"a":"b"}}</script><script>(function(){window.__gtLive={s:function(){}};window.__gtR=function(){};var W="/_gt/switch";})();</script><title>App</title></head><body><script type="module" src="${APP}"></script></body></html>`;
    const rewritten = rewriteSsrAssetTags(
      compilerBootstrapped,
      liveManifest,
      'en',
      { staticSlots: true }
    );
    expect(rewritten).toContain(
      '<script type="importmap">{"imports":{"a":"b"}}</script>'
    );
    expect(rewritten.split('__gtLive={')).toHaveLength(2);
    expect(rewritten).toContain('"/_gt/slots"');
    expect(rewritten).not.toContain('"/_gt/switch"');
    expect(
      rewriteSsrAssetTags(rewritten, liveManifest, 'en', { staticSlots: true })
    ).toBe(rewritten);
  });

  it('localizes and injects liveSwitch into gzip/deflate-compressed HTML and POST HTML while keeping HEAD bodyless', async () => {
    const compress = async (
      text: string,
      format: 'gzip' | 'deflate'
    ): Promise<Uint8Array> => {
      const stream = new Blob([text])
        .stream()
        .pipeThrough(new CompressionStream(format));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    };
    for (const format of ['gzip', 'deflate'] as const) {
      const compressedBody = await compress(SSR_DOCUMENT, format);
      const res = localizeDocumentResponse(
        request('/fr/about'),
        new Response(compressedBody, {
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'content-encoding': format,
            'content-length': String(compressedBody.byteLength),
            etag: '"orig"',
          },
        }),
        liveManifest
      );
      expect(res.headers.get('content-encoding')).toBeNull();
      expect(res.headers.get('content-length')).toBeNull();
      expect(res.headers.get('etag')).toBeNull();
      const html = await res.text();
      expect(html).toContain('<head><script>');
      expect(html).toContain(`src="${localized(APP)}"`);
    }

    const postRes = localizeDocumentResponse(
      new Request(`${ORIGIN}/fr/contact`, { method: 'POST', body: 'name=Ada' }),
      htmlResponse(SSR_DOCUMENT, { 'cache-control': 'no-store' }),
      liveManifest
    );
    expect(postRes.headers.get('cache-control')).toBe('no-store');
    const postHtml = await postRes.text();
    expect(postHtml).toContain('<head><script>');
    expect(postHtml).toContain(`src="${localized(APP)}"`);

    const headRes = localizeDocumentResponse(
      new Request(`${ORIGIN}/fr/about`, { method: 'HEAD' }),
      new Response(null, {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
      liveManifest
    );
    expect(headRes.body).toBeNull();
  });

  it('streams a nonce-free SSR shell immediately on the first executable script before a deferred chunk arrives', async () => {
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    let releaseDeferred!: () => void;
    const deferredGate = new Promise<void>((resolve) => {
      releaseDeferred = resolve;
    });
    const shellChunk = `<!doctype html><html><head><script type="module" src="${APP}"></script></head><body><div id="shell">Loading</div>`;
    const deferredChunk = '<div id="deferred">Ready</div></body></html>';

    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(encoder.encode(shellChunk));
        await deferredGate;
        controller.enqueue(encoder.encode(deferredChunk));
        controller.close();
      },
    });

    const res = wrapHtmlResponse(
      new Response(body, { headers: { 'content-type': 'text/html' } }),
      liveManifest,
      'fr'
    );
    const reader = res.body!.getReader();
    const firstRead = await Promise.race([
      reader.read(),
      new Promise<'timeout'>((resolve) =>
        setTimeout(() => resolve('timeout'), 200)
      ),
    ]);
    expect(firstRead).not.toBe('timeout');
    const firstText = decoder.decode(
      (firstRead as ReadableStreamReadResult<Uint8Array>).value,
      { stream: true }
    );
    expect(firstText).toContain('<head><script>');
    expect(firstText).toContain('__gtM');
    expect(firstText).toContain(`src="${localized(APP)}"`);
    expect(firstText).toContain('<div id="shell">Loading</div>');
    expect(firstText).not.toContain('Ready');

    releaseDeferred();
    let rest = '';
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      rest += decoder.decode(next.value, { stream: true });
    }
    rest += decoder.decode();
    expect(rest).toBe(deferredChunk);
  });

  it('skips non-executable data script blocks in <head> when discovering a body CSP nonce', () => {
    const html = `<!doctype html><html><head><script type="application/ld+json">{"@type":"WebSite"}</script></head><body><script type="module" nonce="bodyNonce" src="${APP}"></script></body></html>`;
    const rewritten = rewriteSsrAssetTags(html, liveManifest, 'fr');
    expect(rewritten).toContain('<head><script nonce="bodyNonce">');
    expect(rewritten).toContain(`src="${localized(APP)}"`);
  });

  it('uses a later nonced script when a same-origin external script precedes it in string and streamed shells', async () => {
    const html = `<!doctype html><html><head><script src="/vendor.js"></script></head><body><script nonce="inlineNonce">boot()</script><script type="module" nonce="inlineNonce" src="${APP}"></script></body></html>`;
    const rewritten = rewriteSsrAssetTags(html, liveManifest, 'fr');
    expect(rewritten).toContain('<head><script nonce="inlineNonce">');
    expect(rewritten).not.toContain('<head><script>');
    expect(rewritten).toContain(`src="${localized(APP)}"`);

    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    let releaseTail!: () => void;
    const tailGate = new Promise<void>((resolve) => {
      releaseTail = resolve;
    });
    const shell = `<!doctype html><html><head><script src="/vendor.js"></script></head><body><script nonce="streamNonce" type="module" src="${APP}"></script><div id="shell">Ready</div>`;
    const tail = '<div>Deferred</div></body></html>';
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(encoder.encode(shell));
        await tailGate;
        controller.enqueue(encoder.encode(tail));
        controller.close();
      },
    });
    const res = wrapHtmlResponse(
      new Response(stream, { headers: { 'content-type': 'text/html' } }),
      liveManifest,
      'fr'
    );
    const reader = res.body!.getReader();
    const firstRead = await Promise.race([
      reader.read(),
      new Promise<'timeout'>((resolve) =>
        setTimeout(() => resolve('timeout'), 200)
      ),
    ]);
    expect(firstRead).not.toBe('timeout');
    const firstText = decoder.decode(
      (firstRead as ReadableStreamReadResult<Uint8Array>).value,
      { stream: true }
    );
    expect(firstText).toContain('<head><script nonce="streamNonce">');
    expect(firstText).toContain(`src="${localized(APP)}"`);
    expect(firstText).toContain('<div id="shell">Ready</div>');

    releaseTail();
    let rest = '';
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      rest += decoder.decode(next.value, { stream: true });
    }
    rest += decoder.decode();
    expect(rest).toBe(tail);

    // Splitting immediately after the external vendor script still uses the CSP header nonce
    const splitMarkup = `<!doctype html><html><head><script src="/vendor.js"></script></head><body><script nonce="cspNonce" type="module" src="${APP}"></script></body></html>`;
    const splitIndex = splitMarkup.indexOf('</script>') + '</script>'.length;
    const cspHeaders = {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': "script-src 'self' 'nonce-cspNonce'",
    };
    const singleChunkRes = wrapHtmlResponse(
      new Response(splitMarkup, { headers: cspHeaders }),
      liveManifest,
      'fr'
    );
    const splitStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(splitMarkup.slice(0, splitIndex)));
        controller.enqueue(encoder.encode(splitMarkup.slice(splitIndex)));
        controller.close();
      },
    });
    const splitChunkRes = wrapHtmlResponse(
      new Response(splitStream, { headers: cspHeaders }),
      liveManifest,
      'fr'
    );
    const singleChunkHtml = await singleChunkRes.text();
    const splitChunkHtml = await splitChunkRes.text();
    expect(singleChunkHtml).toContain('<head><script nonce="cspNonce">');
    expect(splitChunkHtml).toBe(singleChunkHtml);
  });

  it('localizes Brotli-compressed HTML when supported, preserves progressive flush, and handles already-decoded text-first HTML', async () => {
    let supportsBrotliStream = false;
    try {
      new DecompressionStream('brotli' as CompressionFormat);
      supportsBrotliStream = true;
    } catch {
      supportsBrotliStream = false;
    }

    const brotliBytes = new Uint8Array(brotliCompressSync(SSR_DOCUMENT));
    const brRes = localizeDocumentResponse(
      request('/fr/about'),
      new Response(brotliBytes, {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'content-encoding': 'br',
          'content-length': String(brotliBytes.byteLength),
          etag: '"br-orig"',
        },
      }),
      liveManifest
    );
    if (supportsBrotliStream) {
      expect(brRes.headers.get('content-encoding')).toBeNull();
      expect(brRes.headers.get('content-length')).toBeNull();
      expect(brRes.headers.get('etag')).toBeNull();
      const brHtml = await brRes.text();
      expect(brHtml).toContain('<head><script>');
      expect(brHtml).toContain(`src="${localized(APP)}"`);
    } else {
      expect(brRes.headers.get('content-encoding')).toBe('br');
      expect(brRes.headers.get('content-length')).toBe(
        String(brotliBytes.byteLength)
      );
      expect(new Uint8Array(await brRes.arrayBuffer())).toEqual(brotliBytes);
    }

    // Decoded HTML bodies (such as middleware copies of fetch() responses) with decodedBody: true
    for (const [header, sample] of [
      ['gzip', SSR_DOCUMENT],
      ['deflate', '80 people'],
      ['br', `Hello<script type="module" src="${APP}"></script>`],
      ['br', 'Page unavailable'],
      ['br', ';'],
    ] as const) {
      const decodedRes = localizeDocumentResponse(
        request('/fr/about'),
        new Response(sample, {
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'content-encoding': header,
            'content-length': '12',
          },
        }),
        liveManifest,
        { decodedBody: true }
      );
      expect(decodedRes.headers.get('content-encoding')).toBeNull();
      expect(decodedRes.headers.get('content-length')).toBeNull();
      const output = await decodedRes.text();
      if (sample.includes(APP)) {
        expect(output).toContain('__gtM');
        expect(output).toContain(`src="${localized(APP)}"`);
      } else {
        expect(output).toBe(sample);
      }
    }

    // Progressive Brotli stream with BROTLI_OPERATION_FLUSH delivers the rewritten shell before tail arrives
    if (supportsBrotliStream) {
      const decoder = new TextDecoder();
      let releaseTail!: () => void;
      const tailGate = new Promise<void>((resolve) => {
        releaseTail = resolve;
      });
      const shell = `<!doctype html><html><head><script type="module" src="${APP}"></script></head><body><div id="shell">Loading</div>`;
      const tail = '<div>Loaded</div></body></html>';
      const brotli = createBrotliCompress();
      const compressedStream = new ReadableStream<Uint8Array>({
        start(controller) {
          brotli.on('data', (chunk: Buffer) => {
            controller.enqueue(new Uint8Array(chunk));
          });
          brotli.on('end', () => controller.close());
          brotli.write(shell);
          brotli.flush(zlibConstants.BROTLI_OPERATION_FLUSH, () => {});
          void tailGate.then(() => {
            brotli.end(tail);
          });
        },
      });
      const streamedRes = wrapHtmlResponse(
        new Response(compressedStream, {
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'content-encoding': 'br',
          },
        }),
        liveManifest,
        'fr'
      );
      expect(streamedRes.headers.get('content-encoding')).toBeNull();
      const reader = streamedRes.body!.getReader();
      const firstRead = await Promise.race([
        reader.read(),
        new Promise<'timeout'>((resolve) =>
          setTimeout(() => resolve('timeout'), 300)
        ),
      ]);
      expect(firstRead).not.toBe('timeout');
      const firstText = decoder.decode(
        (firstRead as ReadableStreamReadResult<Uint8Array>).value,
        { stream: true }
      );
      expect(firstText).toContain('<head><script>');
      expect(firstText).toContain(`src="${localized(APP)}"`);
      expect(firstText).toContain('<div id="shell">Loading</div>');
      expect(firstText).not.toContain('Loaded');

      releaseTail();
      let rest = '';
      while (true) {
        const next = await reader.read();
        if (next.done) break;
        rest += decoder.decode(next.value, { stream: true });
      }
      rest += decoder.decode();
      expect(rest).toBe(tail);
    }
  });
});

describe('liveSwitch inline runtime behavior', () => {
  const defaultHtml = rewriteSsrAssetTags(SSR_DOCUMENT, liveManifest, 'en');

  it('registers slots, switches via batch endpoint, updates lang/subscribers/onSwitch, and hits cache on en -> fr -> en', async () => {
    const { M, live, fetchSpy, reload, documentElement } = evalLiveScript(
      defaultHtml,
      async (url) => {
        if (url === `/_gt/switch?locale=fr&chunks=${APP_ID}`) {
          return Response.json({
            locale: 'fr',
            slots: { [APP_ID]: ['Bonjour'] },
          });
        }
        return new Response('Not Found', { status: 404 });
      }
    );

    const slots = M(APP_ID, 'en', ['Hello']);
    expect(slots).toEqual(['Hello']);
    expect(live.v()).toBe(0);
    expect(live.l()).toBeUndefined();
    expect(live.g()).toBeUndefined();

    const sub = vi.fn();
    const unsub = live.u(sub);
    const onSwitch = vi.fn();
    const offSwitch = live.o(onSwitch);

    await live.s('fr');
    expect(slots).toEqual(['Bonjour']);
    expect(documentElement.lang).toBe('fr');
    expect(live.l()).toBe('fr');
    expect(live.v()).toBe(1);
    expect(sub).toHaveBeenCalledTimes(1);
    expect(onSwitch).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Switch back to initial locale: hits cache with zero extra fetches
    await live.s('en');
    expect(slots).toEqual(['Hello']);
    expect(documentElement.lang).toBe('en');
    expect(live.l()).toBe('en');
    expect(live.v()).toBe(2);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    unsub();
    offSwitch();
    await live.s('fr');
    expect(sub).toHaveBeenCalledTimes(2);
    expect(onSwitch).toHaveBeenCalledTimes(2);
    expect(reload).not.toHaveBeenCalled();
  });

  it('falls back to slotsPrefix when switchPath returns 404/405 and uses staticSlots directly', async () => {
    const fallback = evalLiveScript(defaultHtml, async (url) => {
      if (url.startsWith('/_gt/switch')) {
        return new Response('Not Found', { status: 404 });
      }
      if (url === `/_gt/slots/fr/${APP_ID}.json`) {
        return Response.json(['Bonjour']);
      }
      if (url === `/_gt/slots/es/${APP_ID}.json`) {
        return Response.json(['Hola']);
      }
      return new Response('Not Found', { status: 404 });
    });

    const slots = fallback.M(APP_ID, 'en', ['Hello']);
    await fallback.live.s('fr');
    expect(slots).toEqual(['Bonjour']);
    expect(fallback.fetchSpy.mock.calls.map(([u]) => u)).toEqual([
      `/_gt/switch?locale=fr&chunks=${APP_ID}`,
      `/_gt/slots/fr/${APP_ID}.json`,
    ]);

    // Subsequent switches skip switchPath completely
    await fallback.live.s('es');
    expect(slots).toEqual(['Hola']);
    expect(fallback.fetchSpy.mock.calls[2]?.[0]).toBe(
      `/_gt/slots/es/${APP_ID}.json`
    );

    const staticHtml = rewriteSsrAssetTags(SSR_DOCUMENT, liveManifest, 'en', {
      staticSlots: true,
    });
    const direct = evalLiveScript(staticHtml, async (url) => {
      if (url === `/_gt/slots/fr/${APP_ID}.json`) {
        return Response.json(['Bonjour']);
      }
      return new Response('Not Found', { status: 404 });
    });
    const staticSlots = direct.M(APP_ID, 'en', ['Hello']);
    await direct.live.s('fr');
    expect(staticSlots).toEqual(['Bonjour']);
    expect(direct.fetchSpy.mock.calls.map(([u]) => u)).toEqual([
      `/_gt/slots/fr/${APP_ID}.json`,
    ]);
  });

  it('handles __gtM.i fast path and post-switch parallel fetch in both completion orders', async () => {
    let resolveSlots!: (res: Response) => void;
    const { M, live, fetchSpy } = evalLiveScript(defaultHtml, async (url) => {
      if (url === `/_gt/switch?locale=fr&chunks=${APP_ID}`) {
        return Response.json({
          locale: 'fr',
          slots: { [APP_ID]: ['Bonjour'] },
        });
      }
      if (url === `/_gt/switch?locale=fr&chunks=${LAZY_ID}`) {
        return new Promise<Response>((resolve) => {
          resolveSlots = resolve;
        });
      }
      return new Response('Not Found', { status: 404 });
    });

    // Fast path: cur === init skips slot fetches entirely
    const fast = await M.i(async () => ({ ok: true }), [LAZY_ID]);
    expect(fast).toEqual({ ok: true });
    expect(fetchSpy).not.toHaveBeenCalled();

    M(APP_ID, 'en', ['Hello']);
    await live.s('fr');

    // Post-switch: module finishes before slot fetch resolves
    let lazySlots: unknown[] = [];
    const pending = M.i(async () => {
      lazySlots = M(LAZY_ID, 'en', ['Lazy page']);
      return { lazySlots };
    }, [LAZY_ID]);
    await Promise.resolve();
    resolveSlots(
      Response.json({
        locale: 'fr',
        slots: { [LAZY_ID]: ['Page différée'] },
      })
    );
    const loaded = await pending;
    expect(loaded.lazySlots).toEqual(['Page différée']);
  });

  it('cancels stale out-of-order switches when a newer switch wins', async () => {
    let resolveFr!: (res: Response) => void;
    const { M, live, documentElement } = evalLiveScript(
      defaultHtml,
      async (url) => {
        if (url.includes('locale=fr')) {
          return new Promise<Response>((resolve) => {
            resolveFr = resolve;
          });
        }
        if (url.includes('locale=es')) {
          return Response.json({
            locale: 'es',
            slots: { [APP_ID]: ['Hola'] },
          });
        }
        return new Response('Not Found', { status: 404 });
      }
    );

    const slots = M(APP_ID, 'en', ['Hello']);
    const slowFr = live.s('fr');
    const fastEs = live.s('es');
    await fastEs;
    expect(slots).toEqual(['Hola']);
    expect(documentElement.lang).toBe('es');
    expect(live.l()).toBe('es');

    resolveFr(
      Response.json({ locale: 'fr', slots: { [APP_ID]: ['Bonjour'] } })
    );
    await slowFr;
    expect(slots).toEqual(['Hola']);
    expect(documentElement.lang).toBe('es');
    expect(live.l()).toBe('es');
  });

  it('reloads on deploy-skew 404 or slot length mismatch without partial mutation', async () => {
    const skew = evalLiveScript(defaultHtml, async () => {
      return new Response('Not Found', {
        status: 404,
        headers: { 'x-gt-edge-error': 'unknown-chunk' },
      });
    });
    const skewSlots = skew.M(APP_ID, 'en', ['Hello']);
    await skew.live.s('fr');
    expect(skew.reload).toHaveBeenCalledTimes(1);
    expect(skewSlots).toEqual(['Hello']);
    expect(skew.live.v()).toBe(0);

    const mismatch = evalLiveScript(defaultHtml, async () =>
      Response.json({
        locale: 'fr',
        slots: { [APP_ID]: ['Bonjour', 'extra'] },
      })
    );
    const mismatchSlots = mismatch.M(APP_ID, 'en', ['Hello']);
    await mismatch.live.s('fr');
    expect(mismatch.reload).toHaveBeenCalledTimes(1);
    expect(mismatchSlots).toEqual(['Hello']);
    expect(mismatch.live.v()).toBe(0);
  });

  it('handles enableI18n toggles via e() and r() including slot rollback, lazy chunks while disabled, and re-enable', async () => {
    const { M, live, documentElement } = evalLiveScript(
      defaultHtml,
      async (url) => {
        if (url.includes(`locale=fr&chunks=${APP_ID}`)) {
          return Response.json({
            locale: 'fr',
            slots: { [APP_ID]: ['Bonjour'] },
          });
        }
        if (url.includes(`locale=fr&chunks=${LAZY_ID}`)) {
          return Response.json({
            locale: 'fr',
            slots: { [LAZY_ID]: ['Page différée'] },
          });
        }
        return new Response('Not Found', { status: 404 });
      }
    );
    const slots = M(APP_ID, 'en', ['Hello']);
    const sub = vi.fn();
    const onSwitch = vi.fn();
    live.u(sub);
    live.o(onSwitch);

    live.e(false);
    expect(live.g()).toBe(false);
    expect(live.v()).toBe(1);
    expect(sub).toHaveBeenCalledTimes(1);

    await live.r({ locale: 'fr', enableI18n: true });
    expect(live.g()).toBe(true);
    expect(live.l()).toBe('fr');
    expect(slots).toEqual(['Bonjour']);
    expect(documentElement.lang).toBe('fr');
    expect(live.v()).toBe(2);
    expect(onSwitch).toHaveBeenCalledTimes(1);

    // Disabling after switching to fr reverts registered slots and <html lang> to defaultLocale
    await live.r({ locale: 'fr', enableI18n: false });
    expect(live.g()).toBe(false);
    expect(live.l()).toBe('fr');
    expect(slots).toEqual(['Hello']);
    expect(documentElement.lang).toBe('en');
    expect(live.v()).toBe(3);
    expect(onSwitch).toHaveBeenCalledTimes(2);

    // Loading a new chunk while disabled keeps defaultLocale slots
    const lazySlots = M(LAZY_ID, 'en', ['Lazy page']);
    expect(lazySlots).toEqual(['Lazy page']);

    // Re-enabling via e(true) restores selected locale fr on both chunks and <html lang>
    await live.e(true);
    expect(live.g()).toBe(true);
    expect(live.l()).toBe('fr');
    expect(slots).toEqual(['Bonjour']);
    expect(lazySlots).toEqual(['Page différée']);
    expect(documentElement.lang).toBe('fr');
  });

  it('fetches defaultLocale slots when disabling i18n on a page booted in fr, applies default slots to lazy chunks loaded while disabled, and restores fr on re-enable', async () => {
    const frHtml = rewriteSsrAssetTags(SSR_DOCUMENT, liveManifest, 'fr');
    const { M, live, fetchSpy, documentElement } = evalLiveScript(
      frHtml,
      async (url) => {
        if (url === `/_gt/switch?locale=en&chunks=${APP_ID}`) {
          return Response.json({
            locale: 'en',
            slots: { [APP_ID]: ['Hello'] },
          });
        }
        if (url === `/_gt/switch?locale=en&chunks=${LAZY_ID}`) {
          return Response.json({
            locale: 'en',
            slots: { [LAZY_ID]: ['Lazy page'] },
          });
        }
        return new Response('Not Found', { status: 404 });
      }
    );
    documentElement.lang = 'fr';
    const appSlots = M(APP_ID, 'fr', ['Bonjour']);

    // Disable on a fr-booted page: fetches defaultLocale (en) slots
    await live.r({ locale: 'fr', enableI18n: false });
    expect(appSlots).toEqual(['Hello']);
    expect(documentElement.lang).toBe('en');
    expect(live.g()).toBe(false);
    expect(live.l()).toBe('fr');

    // Lazy chunk loaded while disabled awaits en slots BEFORE executing module body
    let topLevelRead: unknown;
    const loaded = await M.i(async () => {
      const lazySlots = M(LAZY_ID, 'fr', ['Page différée']);
      topLevelRead = lazySlots[0];
      return { lazySlots };
    }, [LAZY_ID]);
    expect(topLevelRead).toBe('Lazy page');
    expect(loaded.lazySlots).toEqual(['Lazy page']);

    // Re-enabling restores fr on both chunks from cache with zero additional fetches
    const fetchesBeforeReenable = fetchSpy.mock.calls.length;
    await live.e(true);
    expect(fetchSpy).toHaveBeenCalledTimes(fetchesBeforeReenable);
    expect(appSlots).toEqual(['Bonjour']);
    expect(loaded.lazySlots).toEqual(['Page différée']);
    expect(documentElement.lang).toBe('fr');
    expect(live.g()).toBe(true);
  });

  it('awaits slot fetch in M.i before executing load() so module-level slot reads see the switched locale synchronously', async () => {
    const { M, live } = evalLiveScript(defaultHtml, async (url) => {
      if (url === `/_gt/switch?locale=fr&chunks=${APP_ID}`) {
        return Response.json({
          locale: 'fr',
          slots: { [APP_ID]: ['Bonjour'] },
        });
      }
      if (url === `/_gt/switch?locale=fr&chunks=${LAZY_ID}`) {
        return Response.json({
          locale: 'fr',
          slots: { [LAZY_ID]: ['Page différée'] },
        });
      }
      return new Response('Not Found', { status: 404 });
    });

    M(APP_ID, 'en', ['Hello']);
    await live.s('fr');

    let synchronousRead: unknown;
    await M.i(async () => {
      const lazySlots = M(LAZY_ID, 'en', ['Lazy page']);
      synchronousRead = lazySlots[0];
      return { lazySlots };
    }, [LAZY_ID]);
    expect(synchronousRead).toBe('Page différée');
  });

  it('rechecks the active locale in M.i and awaits the latest locale slots when switching mid-import', async () => {
    let resolveFrLazy!: (res: Response) => void;
    let resolveEsLazy!: (res: Response) => void;
    const { M, live, fetchSpy } = evalLiveScript(defaultHtml, async (url) => {
      if (url === `/_gt/switch?locale=fr&chunks=${APP_ID}`) {
        return Response.json({
          locale: 'fr',
          slots: { [APP_ID]: ['Bonjour'] },
        });
      }
      if (url === `/_gt/switch?locale=es&chunks=${APP_ID}`) {
        return Response.json({
          locale: 'es',
          slots: { [APP_ID]: ['Hola'] },
        });
      }
      if (url === `/_gt/switch?locale=fr&chunks=${LAZY_ID}`) {
        return new Promise<Response>((resolve) => {
          resolveFrLazy = resolve;
        });
      }
      if (url === `/_gt/switch?locale=es&chunks=${LAZY_ID}`) {
        return new Promise<Response>((resolve) => {
          resolveEsLazy = resolve;
        });
      }
      return new Response('Not Found', { status: 404 });
    });

    M(APP_ID, 'en', ['Hello']);
    await live.s('fr');

    let loadExecuted = false;
    let synchronousRead: unknown;
    const pendingImport = M.i(async () => {
      loadExecuted = true;
      const lazySlots = M(LAZY_ID, 'en', ['Lazy page']);
      synchronousRead = lazySlots[0];
      return { lazySlots };
    }, [LAZY_ID]);

    // Switch from fr -> es while the fr lazy slot fetch is still in flight
    await live.s('es');
    resolveFrLazy(
      Response.json({
        locale: 'fr',
        slots: { [LAZY_ID]: ['Page différée'] },
      })
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(loadExecuted).toBe(false);
    expect(fetchSpy).toHaveBeenCalledWith(
      `/_gt/switch?locale=es&chunks=${LAZY_ID}`
    );

    resolveEsLazy(
      Response.json({
        locale: 'es',
        slots: { [LAZY_ID]: ['Página diferida'] },
      })
    );
    const loaded = await pendingImport;
    expect(loadExecuted).toBe(true);
    expect(synchronousRead).toBe('Página diferida');
    expect(loaded.lazySlots).toEqual(['Página diferida']);
  });

  it('rejects M.i without executing load() when slot fetch fails, and retries if locale changes mid-failure', async () => {
    const failedVm = evalLiveScript(defaultHtml, async (url) => {
      if (url === `/_gt/switch?locale=fr&chunks=${APP_ID}`) {
        return Response.json({
          locale: 'fr',
          slots: { [APP_ID]: ['Bonjour'] },
        });
      }
      return new Response('Server Error', { status: 500 });
    });
    failedVm.M(APP_ID, 'en', ['Hello']);
    await failedVm.live.s('fr');

    const loadSpy = vi.fn(async () => ({ ok: true }));
    await expect(failedVm.M.i(loadSpy, [LAZY_ID])).rejects.toThrow();
    expect(loadSpy).not.toHaveBeenCalled();

    let rejectFrLazy!: (err: Error) => void;
    const retryVm = evalLiveScript(defaultHtml, async (url) => {
      if (url === `/_gt/switch?locale=fr&chunks=${APP_ID}`) {
        return Response.json({
          locale: 'fr',
          slots: { [APP_ID]: ['Bonjour'] },
        });
      }
      if (url === `/_gt/switch?locale=es&chunks=${APP_ID}`) {
        return Response.json({
          locale: 'es',
          slots: { [APP_ID]: ['Hola'] },
        });
      }
      if (url === `/_gt/switch?locale=fr&chunks=${LAZY_ID}`) {
        return new Promise<Response>((_resolve, reject) => {
          rejectFrLazy = reject;
        });
      }
      if (url === `/_gt/switch?locale=es&chunks=${LAZY_ID}`) {
        return Response.json({
          locale: 'es',
          slots: { [LAZY_ID]: ['Página diferida'] },
        });
      }
      return new Response('Not Found', { status: 404 });
    });
    retryVm.M(APP_ID, 'en', ['Hello']);
    await retryVm.live.s('fr');

    const pending = retryVm.M.i(async () => {
      const lazySlots = retryVm.M(LAZY_ID, 'en', ['Lazy page']);
      return { lazySlots };
    }, [LAZY_ID]);
    await retryVm.live.s('es');
    rejectFrLazy(new Error('network failure'));
    const retried = await pending;
    expect(retried.lazySlots).toEqual(['Página diferida']);
  });

  it('honors a saved enable-i18n=false cookie and saved locale when replacing a compiler static bootstrap', async () => {
    const cookieManifest = defineManifest({
      ...liveManifest,
      cookieName: 'generaltranslation.locale',
      enableI18nCookieName: 'generaltranslation.enable-i18n',
    });
    const compilerStaticFrHtml =
      `<!doctype html><html><head>` +
      `<script type="importmap">{"imports":{"${APP}":"${localized(APP)}"}}</script>` +
      `<script>(function(){var D="en",I="fr",S=1,P="/_gt/slots",W=null,B=50;` +
      `var C=typeof document!=="undefined"?document.cookie:"",E=!/(?:^|;\\s*)generaltranslation\\.enable-i18n=false(?:;|$)/.test(C),A=I;` +
      `if(S){if(E){document.cookie="generaltranslation.locale=fr;path=/;SameSite=Lax";window.__gtL=I;}else{var m=/(?:^|;\\s*)generaltranslation\\.locale=([^;]*)/.exec(C);if(m)try{window.__gtL=decodeURIComponent(m[1]);}catch(e){}A=window.__gtL||I;}}` +
      `var cur=E?I:D,cl=A,ce=E,ca=Object.create(null),rg=Object.create(null),inf=Object.create(null),sb=new Set(),vr=0,sq=0,sl,eo;` +
      `function nt(){vr++;sb.forEach(function(f){f();});}` +
      `function pt(e,nx,lc){if(!Array.isArray(nx)||nx.length!==e.s.length)return false;for(var i=0;i<nx.length;i++)e.s[i]=nx[i];e.l=lc;return true;}` +
      `function f1(lc,id){return fetch(P+"/"+encodeURIComponent(lc)+"/"+encodeURIComponent(id)+".json").then(function(r){if(!r.ok)throw new Error("slot "+r.status);return r.json();}).then(function(a){(ca[lc]||(ca[lc]=Object.create(null)))[id]=a;});}` +
      `function en(lc,ids){return Promise.all(ids.map(function(id){return f1(lc,id);}));}` +
      `function M(id,lc,ar){var mp=ca[lc]||(ca[lc]=Object.create(null));if(!mp[id])mp[id]=ar.slice();var e={s:ar,l:lc};(rg[id]||(rg[id]=[])).push(e);if(cur!==lc){var tg=cur;en(tg,[id]).then(function(){if(cur!==tg)return;var nx=ca[tg]&&ca[tg][id];if(pt(e,nx,tg))nt();});}return ar;}` +
      `window.__gtM=M;window.__gtLive={s:function(){},e:function(){},r:function(){},u:function(f){sb.add(f);return function(){sb.delete(f);};},v:function(){return vr;},l:function(){return sl;},g:function(){return eo;}};window.__gtR=function(s){return window.__gtLive.r(s);};})();</script>` +
      `<title>App</title></head><body><script type="module" src="${localized(APP)}"></script></body></html>`;

    const rewrittenStaticFrHtml = rewriteSsrAssetTags(
      compilerStaticFrHtml,
      cookieManifest,
      'fr',
      { staticSlots: true, staticDocument: true }
    );
    expect(rewrittenStaticFrHtml.split('__gtLive={')).toHaveLength(2);

    const cookie =
      'generaltranslation.enable-i18n=false; generaltranslation.locale=de';
    for (const [label, html] of [
      ['before static rewriting', compilerStaticFrHtml],
      ['after static rewriting', rewrittenStaticFrHtml],
    ] as const) {
      const fetchSlots = async (url: string) => {
        if (url === `/_gt/slots/en/${APP_ID}.json`) {
          return Response.json(['Hello']);
        }
        if (url === `/_gt/slots/de/${APP_ID}.json`) {
          return Response.json(['Hallo']);
        }
        return new Response('Not Found', { status: 404 });
      };
      const vm = evalLiveScript(html, fetchSlots, {
        cookie,
        initialLang: 'fr',
      });
      const slots = vm.M(APP_ID, 'fr', ['Bonjour']);
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(slots, label).toEqual(['Hello']);
      expect(vm.fetchSpy, label).toHaveBeenCalledWith(
        `/_gt/slots/en/${APP_ID}.json`
      );
      expect(vm.win.__gtL, label).toBe('de');
      expect(vm.doc.cookie, label).toBe(cookie);

      if (label === 'after static rewriting') {
        expect(vm.documentElement.lang).toBe('en');
        expect(vm.live.g()).toBe(false);
        await vm.live.e(true);
        expect(slots).toEqual(['Hallo']);
        expect(vm.documentElement.lang).toBe('de');
      }
    }

    // Selecting staticSlots on an SSR response must NOT overwrite the visitor's saved locale cookie or window.__gtL
    const ssrStaticSlotsHtml = rewriteSsrAssetTags(
      SSR_DOCUMENT,
      cookieManifest,
      'en',
      { staticSlots: true }
    );
    const savedCookie = 'generaltranslation.locale=fr';
    const ssrVm = evalLiveScript(
      ssrStaticSlotsHtml,
      async () => new Response('Not Found', { status: 404 }),
      { cookie: savedCookie, initialLang: 'en' }
    );
    expect(ssrVm.doc.cookie).toBe(savedCookie);
    expect(ssrVm.win.__gtL).toBeUndefined();
  });
});

describe('non-UTF-8 HTML charsets', () => {
  const request = (pathname: string, headers?: HeadersInit) =>
    new Request(`${ORIGIN}${pathname}`, { headers });

  it.each([
    [
      'text/html; charset=iso-8859-1',
      // "Caf<0xe9>" in ISO-8859-1 around a chunk script tag
      new Uint8Array([
        ...new TextEncoder().encode('<head></head><p>Caf'),
        0xe9,
        ...new TextEncoder().encode(
          `</p><script type="module" src="${APP}"></script>`
        ),
      ]),
    ],
    [
      'text/html; charset=shift_jis',
      // "<0x82><0xa0>" ("あ") in Shift-JIS around a chunk script tag
      new Uint8Array([
        ...new TextEncoder().encode('<head></head><p>'),
        0x82,
        0xa0,
        ...new TextEncoder().encode(
          `</p><script type="module" src="${APP}"></script>`
        ),
      ]),
    ],
    [
      'text/html; foo=bar; charset="windows-1252"',
      new Uint8Array([
        ...new TextEncoder().encode('<head></head><p>'),
        0x80,
        ...new TextEncoder().encode(
          `</p><script type="module" src="${APP}"></script>`
        ),
      ]),
    ],
  ])(
    'leaves %s response bytes unmodified without UTF-8 corruption',
    async (contentType, rawBytes) => {
      const original = new Response(rawBytes, {
        headers: { 'content-type': contentType },
      });
      const wrapped = wrapHtmlResponse(original, liveManifest, 'fr');
      expect(wrapped).toBe(original);
      expect(new Uint8Array(await wrapped.arrayBuffer())).toEqual(rawBytes);

      const cookieManifest = defineManifest({
        ...liveManifest,
        enableI18nCookieName: 'gt-enable-i18n',
      });
      const docRes = localizeDocumentResponse(
        request('/fr/about', { cookie: 'gt-enable-i18n=false' }),
        new Response(rawBytes, {
          headers: {
            'content-type': contentType,
            'cache-control': 'public, max-age=300',
          },
        }),
        cookieManifest
      );
      expect(docRes.headers.get('vary')).toBe('Cookie');
      expect(docRes.headers.get('cache-control')).toBe('private, no-store');
      expect(new Uint8Array(await docRes.arrayBuffer())).toEqual(rawBytes);

      // Already-decoded fetch() response still strips stale content-encoding while keeping raw non-UTF-8 bytes intact
      const decodedDoc = localizeDocumentResponse(
        request('/fr/about'),
        new Response(rawBytes, {
          headers: {
            'content-type': contentType,
            'content-encoding': 'gzip',
            'content-length': '999',
            etag: '"stale"',
          },
        }),
        liveManifest,
        { decodedBody: true }
      );
      expect(decodedDoc.headers.get('content-encoding')).toBeNull();
      expect(decodedDoc.headers.get('content-length')).toBeNull();
      expect(decodedDoc.headers.get('etag')).toBeNull();
      expect(new Uint8Array(await decodedDoc.arrayBuffer())).toEqual(rawBytes);
    }
  );

  it.each([
    'text/html',
    'text/html; charset=utf-8',
    'text/html; charset="UTF-8"',
    "text/html; foo=bar; charset='utf8'",
    'text/html; charset=us-ascii',
    'text/html; charset=ASCII',
    'application/xhtml+xml; charset=utf-8',
  ])('still rewrites UTF-8-compatible %s documents', async (contentType) => {
    const res = localizeDocumentResponse(
      request('/fr/about'),
      new Response(SSR_DOCUMENT, {
        headers: { 'content-type': contentType },
      }),
      validated
    );
    expect(await res.text()).toBe(LOCALIZED_DOCUMENT);
  });

  it('merges locale resolver Vary headers on non-UTF-8 charset pass-through', async () => {
    const rawBytes = new Uint8Array([
      ...new TextEncoder().encode('<head></head><p>Bonjour '),
      0x80,
      ...new TextEncoder().encode(
        `</p><script type="module" src="${APP}"></script>`
      ),
    ]);
    const res = localizeDocumentResponse(
      request('/about', { 'accept-language': 'fr,en;q=0.5' }),
      new Response(rawBytes, {
        headers: {
          'content-type': 'text/html; charset=windows-1252',
          'cache-control': 'public, max-age=300',
          vary: 'Accept-Encoding',
        },
      }),
      validated,
      { resolveLocale: fromAcceptLanguage }
    );
    expect(res.headers.get('vary')).toBe('Accept-Encoding, Accept-Language');
    expect(res.headers.get('cache-control')).toBe('public, max-age=300');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(rawBytes);

    const cookieManifest = defineManifest({
      ...validated,
      enableI18nCookieName: 'gt-enable-i18n',
    });
    const disabledRes = localizeDocumentResponse(
      request('/about', {
        'accept-language': 'fr',
        cookie: 'gt-enable-i18n=false',
      }),
      new Response(rawBytes, {
        headers: {
          'content-type': 'text/html; charset=windows-1252',
          'cache-control': 'public, max-age=300',
          vary: 'Accept-Encoding',
        },
      }),
      cookieManifest,
      { resolveLocale: fromAcceptLanguage }
    );
    expect(disabledRes.headers.get('vary')).toBe(
      'Accept-Encoding, Accept-Language, Cookie'
    );
    expect(disabledRes.headers.get('cache-control')).toBe('private, no-store');
    expect(new Uint8Array(await disabledRes.arrayBuffer())).toEqual(rawBytes);
  });
});

describe('SRI integrity attribute handling', () => {
  const request = (pathname: string) => new Request(`${ORIGIN}${pathname}`);

  it('rewrites byte-identical passthrough chunks with integrity, keeps translated SRI assets on one consistent URL, and reports once per manifest', async () => {
    const html = [
      '<!doctype html><html><head>',
      `<link rel="modulepreload" href="${APP}" integrity="sha384-linkA">`,
      `<link integrity="sha384-linkB" rel="modulepreload" href="${LAZY}?v=2">`,
      `<link rel="modulepreload" href="${VENDOR}" integrity="sha384-vendorPass">`,
      `<script type="importmap">{"imports":{"app":"${APP}","vendor":"${VENDOR}"}}</script>`,
      `<script type="module" src="${APP}" integrity="sha384-scriptA"></script>`,
      `<script integrity="sha384-scriptB" type="module" src="${LAZY}?v=1"></script>`,
      `<script type="module" src="${VENDOR}" integrity="sha384-vendorScript"></script>`,
      '</head><body>',
      `<script>import("${APP}");window.__S__={"entry":"${APP}","lazy":"${LAZY}","vendor":"${VENDOR}"}</script>`,
      '</body></html>',
    ].join('');

    const expected = [
      '<!doctype html><html><head>',
      `<link rel="modulepreload" href="${APP}" integrity="sha384-linkA">`,
      `<link integrity="sha384-linkB" rel="modulepreload" href="${LAZY}?v=2">`,
      `<link rel="modulepreload" href="${localized(VENDOR)}" integrity="sha384-vendorPass">`,
      `<script type="importmap">{"imports":{"app":"${APP}","vendor":"${localized(VENDOR)}"}}</script>`,
      `<script type="module" src="${APP}" integrity="sha384-scriptA"></script>`,
      `<script integrity="sha384-scriptB" type="module" src="${LAZY}?v=1"></script>`,
      `<script type="module" src="${localized(VENDOR)}" integrity="sha384-vendorScript"></script>`,
      '</head><body>',
      `<script>import("${APP}");window.__S__={"entry":"${APP}","lazy":"${LAZY}","vendor":"${localized(VENDOR)}"}</script>`,
      '</body></html>',
    ].join('');

    const isolatedManifest = defineManifest(manifest);
    const onError = vi.fn();

    expect(rewriteSsrAssetTags(html, isolatedManifest, 'fr', { onError })).toBe(
      expected
    );
    expect(onError).toHaveBeenCalledTimes(1);
    expect(String(onError.mock.calls[0]?.[0])).toContain('integrity');

    // Ordinary reference appearing BEFORE a protected translated tag also stays on one URL
    const preloadBeforeSri = [
      '<!doctype html><html><head>',
      `<link rel="modulepreload" href="${APP}">`,
      `<script type="module" src="${APP}" integrity="sha384-scriptA"></script>`,
      `<script type="module" src="${LAZY}"></script>`,
      '</head><body></body></html>',
    ].join('');
    const expectedPreloadBeforeSri = [
      '<!doctype html><html><head>',
      `<link rel="modulepreload" href="${APP}">`,
      `<script type="module" src="${APP}" integrity="sha384-scriptA"></script>`,
      `<script type="module" src="${localized(LAZY)}"></script>`,
      '</head><body></body></html>',
    ].join('');
    expect(
      rewriteSsrAssetTags(preloadBeforeSri, defineManifest(manifest), 'fr')
    ).toBe(expectedPreloadBeforeSri);
    const singleChunkRes = localizeDocumentResponse(
      request('/fr/about'),
      new Response(preloadBeforeSri, {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
      defineManifest(manifest)
    );
    expect(await singleChunkRes.text()).toBe(expectedPreloadBeforeSri);

    // Passthrough-only SRI page localizes cleanly without calling onError
    const passthroughOnlyManifest = defineManifest(manifest);
    const passthroughOnError = vi.fn();
    const passthroughHtml = `<head><script type="module" src="${VENDOR}" integrity="sha384-vendor"></script></head>`;
    expect(
      rewriteSsrAssetTags(passthroughHtml, passthroughOnlyManifest, 'fr', {
        onError: passthroughOnError,
      })
    ).toBe(
      `<head><script type="module" src="${localized(VENDOR)}" integrity="sha384-vendor"></script></head>`
    );
    expect(passthroughOnError).not.toHaveBeenCalled();

    // Second call with the same manifest does not re-report
    const streamedManifest = defineManifest(manifest);
    const streamOnError = vi.fn();
    const byteByByte = localizeDocumentResponse(
      request('/fr/about'),
      new Response(byteStream(html), {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
      streamedManifest,
      { onError: streamOnError }
    );
    expect(await byteByByte.text()).toBe(expected);
    expect(streamOnError).toHaveBeenCalledTimes(1);

    // Split mid-tag across attribute boundaries
    const splitPieces = [
      html.slice(0, html.indexOf('integrity="sha384-linkA"') + 5),
      html.slice(
        html.indexOf('integrity="sha384-linkA"') + 5,
        html.indexOf('src="' + APP + '"') + 12
      ),
      html.slice(
        html.indexOf('src="' + APP + '"') + 12,
        html.indexOf('sha384-scriptB') + 6
      ),
      html.slice(html.indexOf('sha384-scriptB') + 6),
    ];
    const splitRes = localizeDocumentResponse(
      request('/fr/about'),
      new Response(piecesStream(splitPieces), {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      }),
      streamedManifest,
      { onError: streamOnError }
    );
    expect(await splitRes.text()).toBe(expected);
    expect(streamOnError).toHaveBeenCalledTimes(1);
  });

  it('ignores external CDN SRI tags, comments, empty integrity, and throwing onError hooks while rewriting local tags', async () => {
    const cleanManifest = defineManifest(manifest);
    const onError = vi.fn();
    const safeHtml = [
      '<!doctype html><html><head>',
      `<!-- <script src="${APP}" integrity="sha384-commented"></script> -->`,
      '<script src="https://cdn.example.com/lib.js" integrity="sha384-cdn"></script>',
      '<link rel="stylesheet" href="/assets/app.css" integrity="sha384-css">',
      `<script src="${APP}" integrity="" data-integrity="sha384-data"></script>`,
      `<script>const sample = '<script src="${APP}" integrity="sha384-inline">'; const u = "${LAZY}";</script>`,
      '</head><body></body></html>',
    ].join('');

    const rewritten = rewriteSsrAssetTags(safeHtml, cleanManifest, 'fr', {
      onError,
    });
    expect(onError).not.toHaveBeenCalled();
    expect(rewritten).toContain(
      '<script src="https://cdn.example.com/lib.js" integrity="sha384-cdn"></script>'
    );
    expect(rewritten).toContain(
      `<script src="${localized(APP)}" integrity="" data-integrity="sha384-data"></script>`
    );
    expect(rewritten).toContain(`const u = "${localized(LAZY)}";`);

    // A throwing onError hook must never break streaming HTML
    const throwingManifest = defineManifest(manifest);
    const sriHtml = `<head><script integrity="sha384-x" src="${APP}"></script><script src="${LAZY}"></script></head>`;
    const res = wrapHtmlResponse(
      new Response(byteStream(sriHtml), {
        headers: { 'content-type': 'text/html' },
      }),
      throwingManifest,
      'fr',
      {
        onError() {
          throw new Error('hook boom');
        },
      }
    );
    expect(await res.text()).toBe(
      `<head><script integrity="sha384-x" src="${APP}"></script><script src="${localized(LAZY)}"></script></head>`
    );
  });
});
