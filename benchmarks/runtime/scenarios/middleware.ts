import type { Benchmark } from '../harness/types.ts';

const gtConfig = `${JSON.stringify(
  { defaultLocale: 'en', locales: ['fr', 'es'] },
  null,
  2
)}
`;

const routing = `import { withGTConfig } from 'gt-next/config';
import { createNextMiddleware } from 'gt-next/middleware';
import { NextRequest, type NextResponse } from 'next/server.js';
import { runNodeBench } from '../../bench-kit/node';

export type Expected = {
  kind: 'next' | 'rewrite' | 'redirect' | 'other';
  path?: string;
  locale: string;
};

export type RoutedRequest = {
  path: string;
  acceptLanguage?: string;
  cookies?: Record<string, string>;
  expect: Expected;
};

type GTNextOptions = NonNullable<Parameters<typeof withGTConfig>[1]>;

export const acceptLanguage = {
  en: 'en-US,en;q=0.9',
  fr: 'fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7',
  es: 'es-ES,es;q=0.9,en;q=0.8',
  de: 'de-DE,de;q=0.9',
};

export const localeCookie = 'generaltranslation.locale';
export const resetLocaleCookie = 'generaltranslation.locale-reset';

function toRequest({ path, acceptLanguage, cookies }: RoutedRequest): NextRequest {
  const headers = new Headers({
    accept: 'text/html,application/xhtml+xml',
    'user-agent':
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'sec-fetch-dest': 'document',
  });
  if (acceptLanguage) headers.set('accept-language', acceptLanguage);
  if (cookies) {
    headers.set(
      'cookie',
      Object.entries(cookies)
        .map(([name, value]) => name + '=' + value)
        .join('; ')
    );
  }
  return new NextRequest(new URL(path, 'https://example.com'), { headers });
}

function describe(response: NextResponse): Expected {
  const locale = response.headers.get('x-generaltranslation-locale') ?? '';
  const rewrite = response.headers.get('x-middleware-rewrite');
  if (rewrite) {
    const url = new URL(rewrite);
    return { kind: 'rewrite', path: url.pathname + url.search, locale };
  }
  const location = response.headers.get('location');
  if (location) {
    const url = new URL(location);
    return { kind: 'redirect', path: url.pathname + url.search, locale };
  }
  if (response.headers.get('x-middleware-next') === '1') {
    return { kind: 'next', locale };
  }
  return { kind: 'other', locale };
}

/** Builds the middleware from the env vars this ref's withGTConfig() sets, which createNextMiddleware() reads when called, not at import. */
export async function benchMiddleware(
  options: GTNextOptions,
  requests: RoutedRequest[]
): Promise<void> {
  const { env } = withGTConfig(
    {},
    { config: './node/middleware/gt.config.json', ...options }
  ) as { env: Record<string, string | undefined> };
  for (const [name, value] of Object.entries(env)) {
    if (value !== undefined) process.env[name] = value;
  }

  const middleware = createNextMiddleware();
  const nextRequests = requests.map(toRequest);

  let returnsPromise = false;
  const failures: string[] = [];
  for (const [index, request] of requests.entries()) {
    const result = middleware(nextRequests[index]);
    returnsPromise ||= result instanceof Promise;
    const actual = describe(await result);
    if (JSON.stringify(actual) !== JSON.stringify(request.expect)) {
      failures.push(
        request.path +
          ': expected ' +
          JSON.stringify(request.expect) +
          ', got ' +
          JSON.stringify(actual)
      );
    }
  }
  if (failures.length) {
    throw new Error('Unexpected middleware responses:\\n' + failures.join('\\n'));
  }

  await runNodeBench(
    returnsPromise
      ? async () => {
          let last: NextResponse | undefined;
          for (const request of nextRequests) last = await middleware(request);
          return last;
        }
      : () => {
          let last: NextResponse | undefined;
          for (const request of nextRequests) last = middleware(request);
          return last;
        }
  );
}
`;

const defaultRouting = `import {
  acceptLanguage,
  benchMiddleware,
  localeCookie,
  resetLocaleCookie,
} from './routing';

await benchMiddleware({}, [
  {
    path: '/',
    acceptLanguage: acceptLanguage.en,
    expect: { kind: 'rewrite', path: '/en/', locale: 'en' },
  },
  {
    path: '/about',
    acceptLanguage: acceptLanguage.fr,
    expect: { kind: 'redirect', path: '/fr/about', locale: 'fr' },
  },
  {
    path: '/fr/about',
    acceptLanguage: acceptLanguage.fr,
    cookies: { [localeCookie]: 'fr' },
    expect: { kind: 'next', locale: 'fr' },
  },
  {
    path: '/pricing',
    acceptLanguage: acceptLanguage.en,
    cookies: { [localeCookie]: 'es' },
    expect: { kind: 'redirect', path: '/es/pricing', locale: 'es' },
  },
  {
    path: '/es/blog/2026/hello-world?ref=newsletter',
    acceptLanguage: acceptLanguage.es,
    cookies: { [localeCookie]: 'es' },
    expect: { kind: 'next', locale: 'es' },
  },
  {
    path: '/fr/account/settings',
    acceptLanguage: acceptLanguage.fr,
    cookies: { [localeCookie]: 'es', [resetLocaleCookie]: 'true' },
    expect: { kind: 'redirect', path: '/es/account/settings', locale: 'es' },
  },
  {
    path: '/en/docs/getting-started',
    acceptLanguage: acceptLanguage.de,
    expect: { kind: 'next', locale: 'en' },
  },
  {
    path: '/docs/getting-started',
    acceptLanguage: acceptLanguage.de,
    expect: { kind: 'rewrite', path: '/en/docs/getting-started', locale: 'en' },
  },
]);
`;

const pathConfigRouting = `import {
  acceptLanguage,
  benchMiddleware,
  localeCookie,
  resetLocaleCookie,
} from './routing';

await benchMiddleware(
  {
    pathConfig: {
      '/about': { fr: '/a-propos', es: '/acerca-de' },
      '/pricing': { fr: '/tarifs', es: '/precios' },
      '/contact': { fr: '/contactez-nous', es: '/contacto' },
      '/careers': { fr: '/carrieres', es: '/empleo' },
      '/careers/[id]': { fr: '/carrieres/[id]', es: '/empleo/[id]' },
      '/products': { fr: '/produits', es: '/productos' },
      '/products/[id]': { fr: '/produits/[id]', es: '/productos/[id]' },
      '/products/[id]/reviews': {
        fr: '/produits/[id]/avis',
        es: '/productos/[id]/opiniones',
      },
      '/blog': { fr: '/blogue', es: '/blog' },
      '/blog/[...slug]': { fr: '/blogue/[...slug]', es: '/blog/[...slug]' },
      '/docs/[[...slug]]': { fr: '/documentation/[[...slug]]', es: '/documentacion/[[...slug]]' },
      '/account/settings': { fr: '/compte/parametres', es: '/cuenta/ajustes' },
    },
  },
  [
    {
      path: '/',
      acceptLanguage: acceptLanguage.en,
      expect: { kind: 'rewrite', path: '/en/', locale: 'en' },
    },
    {
      path: '/about',
      acceptLanguage: acceptLanguage.fr,
      expect: { kind: 'redirect', path: '/fr/a-propos', locale: 'fr' },
    },
    {
      path: '/fr/a-propos',
      acceptLanguage: acceptLanguage.fr,
      cookies: { [localeCookie]: 'fr' },
      expect: { kind: 'rewrite', path: '/fr/about', locale: 'fr' },
    },
    {
      path: '/es/productos/42/opiniones?page=2',
      acceptLanguage: acceptLanguage.es,
      cookies: { [localeCookie]: 'es' },
      expect: {
        kind: 'rewrite',
        path: '/es/products/42/reviews?page=2',
        locale: 'es',
      },
    },
    {
      path: '/products/42',
      acceptLanguage: acceptLanguage.en,
      expect: { kind: 'rewrite', path: '/en/products/42', locale: 'en' },
    },
    {
      path: '/fr/blogue/2026/bonjour',
      acceptLanguage: acceptLanguage.fr,
      cookies: { [localeCookie]: 'fr' },
      expect: { kind: 'rewrite', path: '/fr/blog/2026/bonjour', locale: 'fr' },
    },
    {
      path: '/fr/compte/parametres',
      acceptLanguage: acceptLanguage.fr,
      cookies: { [localeCookie]: 'es', [resetLocaleCookie]: 'true' },
      expect: { kind: 'redirect', path: '/es/cuenta/ajustes', locale: 'es' },
    },
    {
      path: '/status',
      acceptLanguage: acceptLanguage.es,
      expect: { kind: 'redirect', path: '/es/status', locale: 'es' },
    },
  ]
);
`;

const requestCount = 8;

export const benchmark: Benchmark = {
  id: 'middleware',
  title: '`createNextMiddleware()` per request',
  order: 6,
  files: () => ({
    'node/middleware/gt.config.json': gtConfig,
    'node/middleware/routing.ts': routing,
    'node/middleware/default.ts': defaultRouting,
    'node/middleware/path-config.ts': pathConfigRouting,
  }),
  measures: [
    {
      kind: 'node',
      label: `${requestCount} requests, default routing`,
      entry: 'node/middleware/default.ts',
      operations: requestCount,
      operation: 'request',
    },
    {
      kind: 'node',
      label: `${requestCount} requests, \`pathConfig\` localized paths`,
      entry: 'node/middleware/path-config.ts',
      operations: requestCount,
      operation: 'request',
    },
  ],
};
