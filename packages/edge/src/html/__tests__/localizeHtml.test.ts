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
import { fromCookie } from '../../locale/resolveLocale';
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
      'a gzip-compressed',
      'GET',
      'gt-enable-i18n=true',
      'Accept-Encoding, Cookie',
      'public, max-age=300',
    ],
    [
      'a gzip-compressed',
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
      const body = compressed ? new Uint8Array([0x1f, 0x8b, 0x08, 0x00]) : null;
      const response = localizeDocumentResponse(
        new Request(`${ORIGIN}/fr/about`, { method, headers: { cookie } }),
        new Response(body, {
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'public, max-age=300',
            ...(compressed && {
              'content-encoding': 'gzip',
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
        expect(response.headers.get('content-encoding')).toBe('gzip');
        expect(response.headers.get('content-length')).toBe('4');
        expect(new Uint8Array(await response.arrayBuffer())).toEqual(body);
      } else {
        expect(response.body).toBeNull();
      }
    }
  );

  it('leaves a compressed document alone without an enable-i18n cookie', () => {
    const original = new Response(new Uint8Array([0x1f, 0x8b]), {
      headers: { 'content-type': 'text/html', 'content-encoding': 'gzip' },
    });

    expect(
      localizeDocumentResponse(request('/fr/about'), original, validated)
    ).toBe(original);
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
