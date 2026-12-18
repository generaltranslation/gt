<p align="center">
  <a href="https://generaltranslation.com/docs">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://generaltranslation.com/brand/gt-logo-dark.svg">
      <img alt="General Translation" src="https://generaltranslation.com/brand/gt-logo-light.svg" width="100" height="100">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://generaltranslation.com/docs"><strong>Documentation</strong></a> · <a href="https://github.com/generaltranslation/gt/issues">Report Bug</a>
</p>

# gt-svelte

General Translation for Svelte 5 and SvelteKit.

## Installation

```bash
npm install gt-svelte@samsara
npm install --save-dev gt@samsara
```

## Quick Start

These steps are for SvelteKit 3. The `gtSvelte()` plugin requires Vite 6 or
later. SvelteKit 3.4.1 requires Node.js 22.17 or later, Vite `^8.0.12`, and
Svelte `^5.57.1`. On SvelteKit 2, see [SvelteKit 2](#sveltekit-2).

After installing `gt-svelte`, run `npx gt init` or create `gt.config.json`
at the project root for local catalogs:

```json
{
  "defaultLocale": "en",
  "locales": ["fr"],
  "files": { "gt": { "output": "src/_gt/[locale].json" } }
}
```

Add the preprocessor to the `sveltekit()` plugin in `vite.config.ts`, and
`gtSvelte()`, which passes your project ID to the browser. `<T>` is prepared
at build time:

```ts
// vite.config.ts
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { gtPreprocess } from 'gt-svelte/preprocess';
import { gtSvelte } from 'gt-svelte/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    sveltekit({ preprocess: [gtPreprocess()], adapter: adapter() }),
    gtSvelte(),
  ],
  server: { fs: { allow: ['gt.config.json'] } },
});
```

Initialize GT in a module that both the server and the browser import. The
examples import it through the `#lib/*` subpath import that replaces `$lib`
in SvelteKit 3 (`"imports": { "#lib/*": "./src/lib/*" }` in
`package.json`), with the file extension TypeScript needs to resolve it:

```ts
// src/lib/gt.ts
import { initializeGT } from 'gt-svelte';
import gtConfig from '../../gt.config.json';

initializeGT({
  defaultLocale: gtConfig.defaultLocale,
  locales: gtConfig.locales,
  loadTranslations: async (locale) =>
    (await import(`../_gt/${locale}.json`)).default,
});
```

Load translations in a `load` function and pass them to `<GTProvider>`:

```ts
// src/routes/+layout.server.ts
import '#lib/gt.ts';
import { loadTranslations, parseLocale } from 'gt-svelte';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ request }) => ({
  gt: await loadTranslations(parseLocale(request)),
});
```

```svelte
<!-- src/routes/+layout.svelte -->
<script lang="ts">
  import '#lib/gt.ts';
  import { GTProvider } from 'gt-svelte';

  let { data, children } = $props();
</script>

<GTProvider locale={data.gt.locale} translations={data.gt.translations}>
  {@render children()}
</GTProvider>
```

To set `<html lang dir>`, write `<html lang="%lang%" dir="%dir%">` in
`src/app.html` and fill it in a server hook. Hook types such as `Handle`,
`ServerInit`, and `sequence` come from `@sveltejs/kit/hooks`:

```ts
// src/hooks.server.ts
import type { Handle } from '@sveltejs/kit/hooks';
import '#lib/gt.ts';
import { getLocaleDirection, parseLocale } from 'gt-svelte';

export const handle: Handle = ({ event, resolve }) => {
  const locale = parseLocale(event.request);
  return resolve(event, {
    transformPageChunk: ({ html }) =>
      html
        .replace('%lang%', locale)
        .replace('%dir%', getLocaleDirection(locale)),
  });
};
```

Mark content with `<T>`, then generate local catalogs with the CLI:

```svelte
<script lang="ts">
  import { T, Var } from 'gt-svelte';
  let { user } = $props();
</script>

<T>Welcome back, <b><Var>{user.name}</Var></b>!</T>
```

```bash
npx gt generate
```

`gt generate` copies source text. Translate the values in `src/_gt/fr.json`
yourself, or sign in and run `npx gt translate` instead.

Whitespace inside `<T>` renders as it does anywhere else in Svelte: content
wrapped across lines keeps a space between words, and the extracted source
matches what Svelte renders.

## Messages and locale changes

Call the hooks during component initialization. Use the tags in markup or
`$derived` so the text updates when the locale changes:

```svelte
<script lang="ts">
  import { msg, useGT, useMessages, useSetLocale } from 'gt-svelte';
  let { name } = $props();
  const t = useGT();
  const m = useMessages();
  const save = msg({ context: 'button' })`Save`;
  const setLocale = useSetLocale();
</script>

<p>{t`Hello, ${{ name }}!`}</p>
<button>{m(save)}</button>
<button onclick={() => setLocale('fr')}>Français</button>
```

`useLocale().current` follows the nearest provider. Outside components,
`await getGT(locale)` and `await getMessages(locale)` return functions bound
to one locale. Pass the request locale on the server; `getLocale()` returns
the configured default there, not another request's locale.

The root provider updates `<html lang dir>` and the locale cookie
(`localeCookieName`) in the browser. Without a locale or snapshot it checks
the cookie, then browser languages, after hydration. `await setLocale('fr')`
loads translations before switching. If loading fails, the promise rejects
and the current locale stays active. `onLocaleChange(listener)` runs after a
change and returns an unsubscribe function.

Inside `<Plural>` or `<Ordinal>`, use `<N />` to format the nearest count. A translation can move it between branches:

```svelte
<Plural n={count} one="One file"><N /> files</Plural>
```

## Browser-only apps

For an SPA without server rendering, initialize before mounting. Only
`gt-svelte/spa` exports the standalone `t` and `m`. Components can use the
same hooks without a provider.

```ts
import { initializeGTSPA, t, m } from 'gt-svelte/spa';
import { msg } from 'gt-svelte';

await initializeGTSPA({
  defaultLocale: 'en',
  locales: ['fr'],
  loadTranslations: async (locale) =>
    (await import(`./_gt/${locale}.json`)).default,
});

document.title = t`Home`;
const save = m(msg`Save`);
```

An explicit `locale` takes precedence over the cookie and browser languages.
In an SPA, changing locale reloads the page after persisting the new locale,
so messages evaluated at module scope also update. A regular provider switches
in place.

## Testing

Alias both `gt-svelte` and `gt-svelte/spa` to `gt-svelte/testing` in your test runner. Call `initializeGT({ defaultLocale: 'en' })` to render the source without a provider or loader. To render a fixed catalog, pass `locale: 'fr'` and `translations: { fr: catalog }` too. A locale change does nothing; initialize again to test another locale.

## Runtime translation

For development, use a project key restricted to **Runtime translation**
in a git-ignored `.env.local` and keep the dev server private:

```bash
GT_PROJECT_ID=your-project-id
GT_API_KEY=your-api-key
```

In development, `<T>` content and `useGT()` and `useMessages()` messages that
have no translation yet are translated as you add them. `gtSvelte()` passes
the API key to the browser only while the dev server runs; builds never
contain it. The plugin defines credentials per Vite server without copying
them into `process.env`. For server modules Vite doesn't transform, pass
credentials in server-only configuration or set them in the server environment.

To translate a string at runtime in production, call `tx()` from server code,
such as a `load` function in `+page.server.ts` or an endpoint. It reads
`GT_API_KEY` from the server's environment:

```ts
// src/routes/[lang]/+page.server.ts
import '#lib/gt.ts';
import { tx } from 'gt-svelte';

export const load = async ({ params }) => ({
  status: await tx({ locale: params.lang })`Your order has shipped`,
});
```

### SvelteKit 2

SvelteKit 2 reads Svelte options from `svelte.config.js`. Add the
preprocessor last there:

```js
// svelte.config.js
import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { gtPreprocess } from 'gt-svelte/preprocess';

export default {
  preprocess: [vitePreprocess(), gtPreprocess()],
  kit: { adapter: adapter() },
};
```

Add `gtSvelte()` after `sveltekit()` in `vite.config.ts`:

```ts
// vite.config.ts
import { sveltekit } from '@sveltejs/kit/vite';
import { gtSvelte } from 'gt-svelte/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [sveltekit(), gtSvelte()],
  server: { fs: { allow: ['gt.config.json'] } },
});
```

Import `src/lib/gt.ts` as `$lib/gt` instead of `#lib/gt.ts`, and import hook
types such as `Handle` from `@sveltejs/kit`.

See the [full documentation](https://generaltranslation.com/docs) for guides and API reference.
