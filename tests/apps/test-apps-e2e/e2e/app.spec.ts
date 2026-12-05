import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { getApp } from '../apps.mjs';
import { expect, test, watchBrowserErrors } from './fixtures';

const appName = process.env.GT_TEST_APP;
const app = getApp(appName);
const localeSelectorName = 'General Translation locale selector';

test(`${appName} renders local translations and switches locales`, async ({
  page,
  request,
  browser,
}) => {
  switch (app.kind) {
    case 'react':
      await testReactApp(page);
      break;
    case 'vue-spa':
      await testVueSpa(page);
      break;
    case 'sveltekit':
      await testSvelteKitApp(page, request);
      break;
    case 'sveltekit-3':
      await testSvelteKitApp(page, request);
      await testSvelteKit3App(page, request);
      break;
    case 'next':
      await testNextApp(page);
      break;
    case 'next-dictionary':
      await testDictionaryApp(page);
      break;
    case 'next-routing':
      await testRoutingApp(page);
      break;
    case 'next-routing-cache':
      await testRoutingApp(page, true);
      break;
    case 'next-pages':
      await testPagesApp(page);
      break;
    case 'tanstack':
      await testTanStackApp(page);
      break;
    case 'tanstack-routing':
      await testTanStackRoutingApp(page, request);
      break;
    case 'tanstack-spa':
      await testTanStackSpaShell(page, browser);
      break;
    case 'node':
      await testNodeApp(browser, request);
      break;
    default:
      throw new Error(`Unsupported app kind: ${app.kind}`);
  }
});

async function testReactApp(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText('Locale: en')).toBeVisible();
  await expect(page.getByText('A string translated with useGT.')).toBeVisible();

  await selectLocale(page, 'fr');
  await expect(page.getByText('Locale: fr')).toBeVisible();
  await expect(
    page.getByText('Une chaîne traduite à l’aide de useGT.')
  ).toBeVisible();
  await page.reload();
  await expect(page.getByText('Locale: fr')).toBeVisible();

  await selectLocale(page, 'zh');
  await expect(page.getByText('Locale: zh')).toBeVisible();
  await expect(page.getByText('使用 useGT 翻译的文本。')).toBeVisible();

  await selectLocale(page, 'en');
  await expect(page.getByText('Locale: en')).toBeVisible();
  await expect(page.getByText('A string translated with useGT.')).toBeVisible();
}

async function testVueSpa(page: Page) {
  await page.context().clearCookies();
  await page.context().addCookies([
    {
      name: 'generaltranslation.locale',
      value: 'fr',
      url: app.baseURL,
    },
  ]);

  await page.goto('/');
  await expect(
    page.getByRole('heading', {
      name: 'Traduction de module chargée après l’initialisation de la SPA.',
    })
  ).toBeVisible();
  await expect(
    page.getByText('La traduction du composant partage l’exécution SPA.')
  ).toBeVisible();
  await expect(page.getByText('Locale: fr')).toBeVisible();
  await expect(page.getByText('Module evaluations: 1')).toBeVisible();
  await expect(page.getByText('Bootstrap: ready')).toBeVisible();

  await selectLocale(page, 'en');
  await expect(
    page.getByRole('heading', {
      name: 'Module translation loaded after SPA initialization.',
    })
  ).toBeVisible();
  await expect(
    page.getByText('Component translation shares the SPA runtime.')
  ).toBeVisible();
  await expect(page.getByText('Locale: en')).toBeVisible();
  await expect(page.getByText('Module evaluations: 2')).toBeVisible();

  await page.evaluate(() => {
    document.cookie = 'generaltranslation.locale=es;path=/';
  });
  await page.reload();
  await expect(
    page.getByRole('heading', {
      name: 'Module translation loaded after SPA initialization.',
    })
  ).toBeVisible();
  await expect(
    page.getByText('Component translation shares the SPA runtime.')
  ).toBeVisible();
  await expect(page.getByText('Locale: en')).toBeVisible();
  await expect(page.getByText('Module evaluations: 3')).toBeVisible();
  const localeCookie = (await page.context().cookies()).find(
    ({ name }) => name === 'generaltranslation.locale'
  );
  expect(localeCookie?.value).toBe('en');
}

async function testSvelteKitApp(page: Page, request: APIRequestContext) {
  // Server rendering is translated before any client code runs.
  const frenchHtml = await (
    await request.get('/', {
      headers: { cookie: 'generaltranslation.locale=fr' },
    })
  ).text();
  expect(frenchHtml).toContain('Une chaîne traduite à l’aide de useGT.');
  expect(frenchHtml).toContain('title="Documentation (FR)"');

  const hydrationWarnings: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('hydration')) {
      hydrationWarnings.push(message.text());
    }
  });

  await page.context().clearCookies();
  await page.goto('/');
  await expect(page.getByText('Locale: en')).toBeVisible();
  await expect(page.getByTestId('greeting')).toHaveText(
    'Hello, Ada! Read the docs.'
  );
  await expect(page.getByTestId('plural')).toHaveText('You have one message');

  // The client loads French and reorders the link and name.
  await selectLocale(page, 'fr');
  await expect(page.getByText('Locale: fr')).toBeVisible();
  await expect(page.getByTestId('greeting')).toHaveText(
    'Lisez la documentation, Ada !'
  );
  await expect(
    page.getByRole('link', { name: 'documentation' })
  ).toHaveAttribute('title', 'Documentation (FR)');

  // Plural branches follow reactive state inside the translation.
  await page.getByRole('button', { name: 'Ajouter un message' }).click();
  await expect(page.getByTestId('plural')).toHaveText('Vous avez 2 messages');

  // A reload server-renders French from the cookie and hydrates cleanly.
  await page.reload();
  await expect(page.getByText('Locale: fr')).toBeVisible();
  await expect(page.getByTestId('string')).toHaveText(
    'Une chaîne traduite à l’aide de useGT.'
  );
  await page.getByRole('button', { name: 'Ajouter un message' }).click();
  await expect(page.getByTestId('plural')).toHaveText('Vous avez 2 messages');
  expect(hydrationWarnings).toEqual([]);

  await selectLocale(page, 'en');
  await expect(page.getByText('Locale: en')).toBeVisible();
  await expect(page.getByTestId('plural')).toHaveText('You have 2 messages');
}

/** Checks the SvelteKit 3 app's hooks and formatter-wrapped `<T>`. */
async function testSvelteKit3App(page: Page, request: APIRequestContext) {
  // hooks.server.ts sets <html lang dir> from the request locale.
  const frenchHtml = await (
    await request.get('/', {
      headers: { cookie: 'generaltranslation.locale=fr' },
    })
  ).text();
  expect(frenchHtml).toContain('<html lang="fr" dir="ltr">');

  // Content wrapped across lines keeps the spaces Svelte renders.
  await page.context().clearCookies();
  await page.goto('/');
  await expect(page.getByTestId('wrapped')).toHaveText(
    'You can make 7 of 50 recipes'
  );
  await selectLocale(page, 'fr');
  await expect(page.getByTestId('wrapped')).toHaveText(
    'Vous pouvez préparer 7 recettes sur 50'
  );
}

async function testNextApp(page: Page) {
  await page.goto('/');
  await expectNextLocale(page, 'en');
  await expect(
    page.getByText('A server-translated string from getGT.')
  ).toBeVisible();
  await expect(
    page.getByText('A client-translated string from useGT.')
  ).toBeVisible();

  await selectLocale(page, 'fr');
  await expectNextLocale(page, 'fr');
  await expect(
    page.getByText('Une chaîne traduite côté serveur avec getGT.')
  ).toBeVisible();
  await expect(
    page.getByText('Une chaîne traduite côté client avec useGT.')
  ).toBeVisible();
  await page.reload();
  await expectNextLocale(page, 'fr');

  await selectLocale(page, 'zh');
  await expectNextLocale(page, 'zh');
  await expect(page.getByText('来自 getGT 的服务器端译文。')).toBeVisible();
  await expect(page.getByText('来自 useGT 的客户端译文。')).toBeVisible();

  await selectLocale(page, 'en');
  await expectNextLocale(page, 'en');
}

async function testDictionaryApp(page: Page) {
  await page.goto('/');
  await expectNextLocale(page, 'en');
  await expect(
    page.getByRole('heading', { name: 'gt-next dictionary test' })
  ).toBeVisible();
  await expect(
    page.getByText('Hello Ada, this came from a client dictionary lookup.')
  ).toBeVisible();

  await selectLocale(page, 'fr');
  await expectNextLocale(page, 'fr');
  await expect(
    page.getByRole('heading', { name: 'Test de dictionnaire gt-next' })
  ).toBeVisible();
  await expect(
    page.getByText(
      "Bonjour Ada, ce texte vient d'une recherche dans le dictionnaire client."
    )
  ).toBeVisible();
  await page.reload();
  await expectNextLocale(page, 'fr');

  await selectLocale(page, 'zh');
  await expectNextLocale(page, 'zh');
  await expect(
    page.getByRole('heading', { name: 'gt-next dictionary test' })
  ).toBeVisible();

  await selectLocale(page, 'en');
  await expectNextLocale(page, 'en');
}

async function testRoutingApp(page: Page, cacheComponents = false) {
  await page.goto('/');
  await expect(page).toHaveURL(/\/$/);
  await expectNextLocale(page, 'en');

  await page.goto('/fr');
  await expect(page).toHaveURL(/\/fr\/?$/);
  await expectNextLocale(page, 'fr');
  await expect(
    page.getByText(
      cacheComponents
        ? 'A server-translated string from a cached component.'
        : 'Une chaîne traduite côté serveur avec getGT.'
    )
  ).toBeVisible();

  await selectLocale(page, 'zh');
  await expect(page).toHaveURL(/\/zh\/?$/);
  await expectNextLocale(page, 'zh');
  await expect(page.getByText('来自 useGT 的客户端译文。')).toBeVisible();
  await page.reload();
  await expectNextLocale(page, 'zh');

  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expectNextLocale(page, 'en');
  await page.goForward();
  await expect(page).toHaveURL(/\/zh\/?$/);
  await expectNextLocale(page, 'zh');

  await selectLocale(page, 'en');
  await expect(page).toHaveURL(/\/$/);
  await expectNextLocale(page, 'en');
}

test(`${appName} navigates between pages and locales`, async ({ page }) => {
  test.skip(app.packageName !== 'gt-test-next-app-router-locale-routing');
  const frenchClient = 'Une chaîne traduite côté client avec useGT.';
  const chineseClient = '来自 useGT 的客户端译文。';
  const translationsInHtml = 'translationsInHtml' in app;
  const documents: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'document') documents.push(request.url());
  });

  const html = await (await page.request.get('/fr/streamed')).text();
  // The rendered paragraph, not the data block that also carries the text.
  expect(html).toContain(`<p>${frenchClient}</p>`);
  expect(html.includes('data-gt-translations="fr"')).toBe(translationsInHtml);

  // The client component is only on the second page, inside a streamed Suspense boundary.
  await page.goto('/fr/server-only');
  await page.getByRole('link', { name: 'Streamed page', exact: true }).click();
  await expect(page).toHaveURL(/\/fr\/streamed$/);
  await expect(page.getByText(frenchClient)).toBeVisible();
  expect(documents).toHaveLength(1);

  await page.getByRole('link', { name: 'Streamed page (zh)' }).click();
  await expect(page).toHaveURL(/\/zh\/streamed\?from=fr$/);
  await expect(page.getByText(chineseClient)).toBeVisible();
  // A document without Chinese translations loads one that has them.
  expect(documents).toHaveLength(translationsInHtml ? 2 : 1);

  await page.goBack();
  await expect(page).toHaveURL(/\/fr\/streamed$/);
  await expect(page.getByText(frenchClient)).toBeVisible();
  await page.goForward();
  await expect(page.getByText(chineseClient)).toBeVisible();

  await page.getByRole('link', { name: 'Streamed page (en)' }).click();
  await expect(page).toHaveURL(/\/streamed\?from=zh$/);
  await expect(
    page.getByText('A client-translated string from useGT.')
  ).toBeVisible();
  await page.getByRole('link', { name: 'Streamed page (fr)' }).click();
  await expect(page.getByText(frenchClient)).toBeVisible();
});

async function testPagesApp(page: Page) {
  await page.goto('/');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByText('Client locale: en')).toBeVisible();
  await expect(page.getByText('NEXT_LOCALE preference: unset')).toBeVisible();

  await selectLocale(page, 'fr');
  await expect(page).toHaveURL(/\/fr\/?$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(page.getByText('Client locale: fr')).toBeVisible();
  await expect(page.getByText('NEXT_LOCALE preference: fr')).toBeVisible();
  await expectPagesLocaleCookie(page, 'fr');
  await expect(
    page.getByText('Une chaîne traduite avec useGT de gt-next.')
  ).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/fr\/?$/);
  await expect(page.getByText('NEXT_LOCALE preference: fr')).toBeVisible();

  await selectLocale(page, 'zh');
  await expect(page).toHaveURL(/\/zh\/?$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
  await expect(page.getByText('Client locale: zh')).toBeVisible();
  await expectPagesLocaleCookie(page, 'zh');
  await expect(
    page.getByText('用 gt-next 的 useGT 翻译的字符串。')
  ).toBeVisible();

  await selectLocale(page, 'en');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByText('Client locale: en')).toBeVisible();
  await expectPagesLocaleCookie(page, 'en');
}

async function expectPagesLocaleCookie(page: Page, locale: string) {
  const cookies = await page.context().cookies();
  expect(cookies.find(({ name }) => name === 'NEXT_LOCALE')?.value).toBe(
    locale
  );
}

async function testTanStackApp(page: Page) {
  const routes = [
    {
      path: '/ssr',
      locale: 'fr',
      translation: 'Bonjour depuis le fournisseur racine.',
    },
    {
      path: '/spa',
      locale: 'zh',
      translation: '来自根级 Provider 的问候。',
    },
    {
      path: '/data-only',
      locale: 'fr',
      translation: 'Bonjour depuis le fournisseur racine.',
    },
  ];

  await page.context().clearCookies();
  let currentLocale = 'en';

  for (const route of routes) {
    await page.goto(route.path);
    await page.waitForLoadState('networkidle');
    await expectTanStackLocale(page, currentLocale);

    await selectLocale(page, route.locale);
    await expectTanStackLocale(page, route.locale);
    await expect(page.getByText(route.translation)).toBeVisible();
    await page.reload();
    await expectTanStackLocale(page, route.locale);
    currentLocale = route.locale;
  }
}

// Every route serves the shell prerendered in the default locale, so the
// client must hydrate it as rendered and then switch to the visitor's locale.
// The app uses locale routing, so the shell's links must take the visitor's
// locale prefix too.
// /spa's loader runs in the browser; a static host cannot answer the server
// functions other routes call. The static host cannot redirect either, so the
// client moves the visitor onto their locale's URL, as the server would.
async function testTanStackSpaShell(page: Page, browser: Browser) {
  const localeCookie = 'generaltranslation.locale';
  await page.context().clearCookies();
  await page
    .context()
    .addCookies([{ name: localeCookie, value: 'fr', url: app.baseURL }]);
  // Records every locale cookie write: the shell's locale must never replace
  // the visitor's, even between the hydration and visitor renders.
  await page.addInitScript((cookieName) => {
    const cookie = Object.getOwnPropertyDescriptor(
      Document.prototype,
      'cookie'
    )!;
    const writes: string[] = [];
    Object.assign(window, { __gtLocaleCookieWrites: writes });
    Object.defineProperty(document, 'cookie', {
      get: () => cookie.get!.call(document),
      set: (value: string) => {
        if (value.startsWith(`${cookieName}=`))
          writes.push(value.split(';')[0]);
        cookie.set!.call(document, value);
      },
    });
  }, localeCookie);

  await page.goto('/spa');
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveURL(new URL('/fr/spa', app.baseURL).href);
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expectTanStackLocale(page, 'fr');
  await expect(
    page.getByText('Bonjour depuis le fournisseur racine.')
  ).toBeVisible();
  await expect(
    page.getByRole('navigation').getByRole('link', { name: 'SSR', exact: true })
  ).toHaveAttribute('href', '/fr/ssr');
  const cookies = await page.context().cookies();
  expect(cookies.find(({ name }) => name === localeCookie)?.value).toBe('fr');
  const writes = await page.evaluate(
    () =>
      (window as unknown as { __gtLocaleCookieWrites: string[] })
        .__gtLocaleCookieWrites
  );
  expect(writes).not.toHaveLength(0);
  expect(writes.every((write) => write === `${localeCookie}=fr`)).toBe(true);

  await selectLocale(page, 'zh');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
  await expectTanStackLocale(page, 'zh');
  await expect(page.getByText('来自根级 Provider 的问候。')).toBeVisible();

  // A first visit has no cookie, so the browser's languages pick the locale.
  const firstVisit = await browser.newContext({
    baseURL: app.baseURL,
    locale: 'fr-FR',
  });
  try {
    const firstPage = await firstVisit.newPage();
    const errors = watchBrowserErrors(firstPage);
    await firstPage.goto('/spa');
    await expect(firstPage).toHaveURL(new URL('/fr/spa', app.baseURL).href);
    await expect(firstPage.getByTestId('context-href')).toHaveText('/fr/spa');
    await expect(firstPage.locator('html')).toHaveAttribute('lang', 'fr');
    await expectTanStackLocale(firstPage, 'fr');
    expect(errors, 'first-visit browser errors').toEqual([]);
  } finally {
    await firstVisit.close();
  }
}

async function testTanStackRoutingApp(page: Page, request: APIRequestContext) {
  const localeCookie = 'generaltranslation.locale';
  const redirect = await request.get('/ssr', {
    headers: { cookie: `${localeCookie}=fr` },
    maxRedirects: 0,
  });
  expect(redirect.status()).toBeGreaterThanOrEqual(300);
  expect(redirect.status()).toBeLessThan(400);
  expect(redirect.headers()['location']).toMatch(/\/fr\/ssr$/);

  const navLink = (name: string) =>
    page.getByRole('navigation').getByRole('link', { name, exact: true });
  const expectURL = (pathname: string) =>
    expect(page).toHaveURL(new URL(pathname, app.baseURL).href);

  await page.context().clearCookies();
  await page
    .context()
    .addCookies([{ name: localeCookie, value: 'fr', url: app.baseURL }]);
  await page.goto('/ssr');
  await page.waitForLoadState('networkidle');
  await expectURL('/fr/ssr');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expectTanStackLocale(page, 'fr');
  await expect(
    page.getByText('Bonjour depuis le fournisseur racine.')
  ).toBeVisible();
  await expect(navLink('Home')).toHaveAttribute('href', '/fr');
  await expect(navLink('SSR')).toHaveAttribute('href', '/fr/ssr');
  await expect(navLink('SPA')).toHaveAttribute('href', '/fr/spa');
  await page.reload();
  await expectURL('/fr/ssr');
  await expectTanStackLocale(page, 'fr');

  await navLink('Data only').click();
  await expectURL('/fr/data-only');
  await expectTanStackLocale(page, 'fr');

  await page.goto('/zh/spa');
  await page.waitForLoadState('networkidle');
  await expectURL('/zh/spa');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
  await expectTanStackLocale(page, 'zh');
  await expect(page.getByText('来自根级 Provider 的问候。')).toBeVisible();
  await expect(navLink('SSR')).toHaveAttribute('href', '/zh/ssr');

  await selectLocale(page, 'en');
  await expectURL('/spa');
  await expectTanStackLocale(page, 'en');
  await expect(navLink('SSR')).toHaveAttribute('href', '/ssr');
  await page.reload();
  await expectURL('/spa');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expectTanStackLocale(page, 'en');
}

async function testNodeApp(browser: Browser, request: APIRequestContext) {
  for (const locale of ['en', 'fr', 'zh']) {
    const headers = { 'Accept-Language': locale };
    const context = await browser.newContext({ locale });
    const page = await context.newPage();
    const documentResponse = await page.goto('/');
    expect(documentResponse?.ok()).toBe(true);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(
      page.getByRole('heading', { name: 'Hello, world!' })
    ).toBeVisible();

    const greeting = await request.get('/api/greeting', { headers });
    expect(greeting.ok()).toBe(true);
    expect(await greeting.json()).toMatchObject({
      locale,
      message: 'Hello, world!',
    });

    const status = await request.get('/api/status', { headers });
    expect(status.ok()).toBe(true);
    expect(await status.json()).toMatchObject({ locale });

    const missing = await request.get('/missing', { headers });
    expect(missing.status()).toBe(404);
    expect(await missing.json()).toMatchObject({ locale });

    await context.close();
  }
}

async function selectLocale(page: Page, locale: string) {
  await page
    .getByRole('combobox', { name: localeSelectorName })
    .selectOption(locale);
}

async function expectNextLocale(page: Page, locale: string) {
  await expect(page.getByText(`Server locale: ${locale}`)).toBeVisible();
  await expect(page.getByText(`Client locale: ${locale}`)).toBeVisible();
}

async function expectTanStackLocale(page: Page, locale: string) {
  const localePanel = page.locator('.panel').filter({
    has: page.getByText('Provider locale', { exact: true }),
  });
  await expect(localePanel.locator('.value')).toHaveText(locale);
}
