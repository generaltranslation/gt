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

# gt-vue

A lightweight General Translation runtime for Vue 3.3 or later in the 3.x line.

## Installation

```bash
npm install gt-vue@samsara
```

## Quick Start

Call `initializeGT()` once at module scope, then register a plugin with each
Vue app. Each initialization replaces the shared configuration and cache,
so a Vite server restart picks up the new loader. Recreate apps after setup;
don't reinitialize GT for each request or run different configs concurrently.
The `defaultLocale` uses source text, so
`loadTranslations` is never called for that locale. Without
`loadTranslations`, translations load from the GT CDN when `projectId` is set.

```ts
// main.ts
import { createApp } from 'vue';
import { createGT, initializeGT } from 'gt-vue';
import App from './App.vue';

const loadTranslations = async (locale: string) =>
  (await import(`./_gt/${locale}.json`)).default;

initializeGT({ defaultLocale: 'en', locales: ['fr'], loadTranslations });

createApp(App).use(createGT()).mount('#app');
```

## Development translations with Vite

Add `gtVue()` to your Vite config (Vite 6 or later). It passes `GT_PROJECT_ID` to client code,
and `GT_API_KEY` only while the dev server runs, both read from the
environment or Vite's `.env` files. In development, content without a
translation yet is translated on demand and rerenders when it arrives. Never
put an API key in client code or in a public environment variable. Keep
the dev server private and use a key restricted to **Runtime translation**.

The plugin defines credentials per Vite server without copying them into
`process.env`. For server modules Vite doesn't transform, pass credentials
in server-only configuration or set them in the server environment.

```ts
// vite.config.ts
import vue from '@vitejs/plugin-vue';
import { gtVue } from 'gt-vue/vite';
import { defineConfig } from 'vite';

export default defineConfig({ plugins: [vue(), gtVue()] });
```

Module-level `t()` calls run once, before a development translation can
arrive, so they show source text until the translation is in your loaded
files.

## Translating in components

Use `<T>` for rich content. Pass the value as the child of `<Var>` and an optional static `name` to label it for translators.

```vue
<script setup lang="ts">
import { computed } from 'vue';
import { T, Var, useGT, useLocale, useSetLocale } from 'gt-vue';

const name = 'Ada';
const t = useGT();
const greeting = computed(
  () => t({ context: 'homepage' })`Welcome, ${{ name }}!`
);
const locale = useLocale();
const setLocale = useSetLocale();
</script>

<template>
  <main>
    <T context="welcome">
      Hello,
      <Var>{{ name }}</Var>
      !
    </T>
    <p>{{ greeting }}</p>
    <button @click="setLocale(locale === 'en' ? 'fr' : 'en')">
      {{ locale }}
    </button>
  </main>
</template>
```

Call the tag in a render or computed value so Vue can track locale and
translation changes. Use named values, not ICU strings. The message helpers
include `num`, `date`, `time`, `plural`, `ordinal`, `select`, `n`, `part` and `derive`.
Outside components, `await getGT()` and `await getMessages()` return functions
bound to the current locale; get them again after switching.

## Module-level translations in a Vite SPA

Browser-only SPAs can call `t()` at module scope after `initializeGTSPA()` has
loaded the active locale. Use an async bootstrap function, and dynamically
import the rest of the application only after initialization.
This complements rather than replaces the `t()` callback from `useGT()`,
which remains the normal API inside Vue components and for SSR applications.

```ts
// src/index.ts
import { initializeGTSPA } from 'gt-vue/spa';
import gtConfig from '../gt.config.json';
import loadTranslations from './loadTranslations';

async function bootstrap() {
  const gt = await initializeGTSPA({
    defaultLocale: gtConfig.defaultLocale,
    locales: gtConfig.locales,
    loadTranslations,
  });
  const { mount } = await import('./main');
  mount(gt);
}

void bootstrap().catch((error: unknown) => {
  console.error(error);
});
```

Configure the CLI output and the Vite loader to use the same directory:

```json
{
  "defaultLocale": "en",
  "locales": ["fr"],
  "files": {
    "gt": {
      "output": "src/_gt/[locale].json"
    }
  }
}
```

```ts
// src/loadTranslations.ts
export default async function loadTranslations(locale: string) {
  const translations = await import(`./_gt/${locale}.json`);
  return translations.default;
}
```

Create an empty JSON file for each configured target locale before the first
translation run (for example, `src/_gt/fr.json` containing `{}`). The default
locale uses source content and does not need a loader file.

```ts
// src/main.ts
import { createApp } from 'vue';
import type { GTPlugin } from 'gt-vue';
import App from './App.vue';

export function mount(gt: GTPlugin) {
  createApp(App).use(gt).mount('#app');
}
```

Install the plugin returned by `initializeGTSPA()` rather than creating a
second plugin. The returned instance is already preloaded and is the exact
runtime used by `t()`.

```ts
// src/navigation.ts (loaded by the dynamic application import)
import { t } from 'gt-vue/spa';

export const navigation = [t({ context: 'primary navigation' })`Documentation`];
```

Only `gt-vue/spa` exports `t`, `m` and `initializeGTSPA`. The initializer calls
`initializeGT()` for you. Concurrent calls share one startup. Changing locale
writes the cookie and reloads the page so module-level translations run again.
Don't use this entry for SSR.

## Rich content

Statically authored default-slot content inside a custom component participates
in the surrounding translation. The component itself, its props, and its
listeners are preserved while the translated content replaces its default
slot:

```vue
<T>
  <DocsLink to="/docs">Read the documentation</DocsLink>
</T>
```

Content created inside `DocsLink`'s implementation is not visible to the outer
`<T>`. Runtime values still belong in `<Var>`, and conditional alternatives
belong in `<Select>` or `<Plural>`. Scoped and arbitrary named slots depend on
the child component's runtime behavior, so place `<T>` inside those slots or
enclose the dynamic component boundary in `<Var>`. Component tags inside `<T>`
must resolve at runtime; an unresolved component warning from Vue is a
configuration error and is not a supported translation source. Use direct
component tags inside an outer `<T>`: Vue's `<component :is>` and
`is="vue:..."` selector forms are intentionally rejected by extraction because
global runtime registration can change their component identity after build.

Vue built-ins with statically authored default content follow the same rule.
`<Suspense>` needs one additional distinction: its default content participates
in an outer `<T>`, while its fallback slot is preserved but excluded from that
translation. Prefer literal `<Suspense>` with a single default root. Immutable
aliases that the extractor can trace directly to `vue` are also supported.
Re-exported, globally registered, ref/computed-held, and other runtime-wrapped
Suspense aliases are not supported inside an outer `<T>`. Put `<T>` inside those
boundaries instead:

```vue
<Suspense>
  <T>Translatable content</T>
  <template #fallback><T>Loading…</T></template>
</Suspense>
```

## Registered Messages

The `msg` tag captures a message without translating it. Resolve it with `m`
from `useMessages()`. `isMsg()` recognizes a message and `mSource()` formats
it in the source locale.

```vue
<script setup lang="ts">
import { msg, useMessages } from 'gt-vue';

const title = msg({ context: 'page title' })`Settings`;
const m = useMessages();
</script>

<template>
  <h1>{{ m(title) }}</h1>
</template>
```

## Components

- `<T context="..." :max-chars="80" requires-review>` translates rich slot
  content and supplies translation metadata. The deprecated `id` prop is
  accepted for React API compatibility but does not replace the content-based
  catalog hash.
- `<Var>` preserves a dynamic slot value inside `<T>`.
- `<Num>`, `<DateTime>`, `<RelativeTime>` and `<Currency>` take `:value` and an optional `name`. For a numeric relative time, supply the unit: `<RelativeTime :value="-3" unit="day" />`.
- `<Plural :n="count">` selects a named slot as ICU does: an exact number such
  as `#_0`, then the locale's plural category such as `#one`, then the default
  slot.
- `<Ordinal :n="place">` is `<Plural>` for ordinals such as 1st, 2nd and 3rd:
  it selects among the locale's ordinal categories.
- `<N />` formats the count of the nearest `<Plural>` or `<Ordinal>`. A translation can move the count between branches: `<Plural :n="count" one="One file"><N /> files</Plural>`.
- `<Select :value="key">` selects an arbitrary named slot, or the default slot
  when no slot matches.

Use the required `value` prop for every formatting value.

```vue
<Num :value="count" />
<Currency :value="price" currency="USD" />
<DateTime :value="createdAt" :options="{ dateStyle: 'medium' }" />
```

`<DateTime>` uses the medium date style unless `options` sets a style or a
date or time field.

A standalone formatter uses the active locale. Inside `<T>`, source fallbacks
use the default locale and translations use the active locale.

Pass `customMapping` to `initializeGT()` when a catalog uses a locale alias
that should format with a canonical locale. The alias remains the catalog
loader, cache, and cookie value; only formatters and plural rules use the
mapped code.

```ts
initializeGT({
  defaultLocale: 'en-US',
  locales: ['pirate'],
  customMapping: { pirate: { code: 'fr-FR' } },
  loadTranslations,
});
const gt = createGT({ locale: 'pirate' });
```

## Locale selection

The browser matches the explicit locale or preference list, the cookie and
browser languages against `locales` and `defaultLocale`, falling back to
`defaultLocale`. Set `localeCookieName` in `initializeGT()` to change the
`generaltranslation.locale` session cookie. The plugin updates the document's
`lang` and `dir`. Browser catalogs stay loaded for the page's lifetime.

`useLocale()`, `useLocaleProperties()`, `useLocaleDirection()` and
`useFormatLocales()` return readonly refs. `useDefaultLocale()`, `useLocales()`
and `useCustomMapping()` return configuration values directly. Outside Vue,
use `getLocale()`, `getLocaleProperties()`, `getDefaultLocale()`, `getLocales()`,
`resolveCanonicalLocale()` and `getVersionId()`.

With `createGT()`, `await setLocale('fr')` loads translations before committing
the change. Only the latest request wins. Failed loads reject, leaving the
locale and cookie unchanged. `onLocaleChange(listener)` returns an unsubscribe
function. Listeners also hear when an initial source render gets translations.

## Testing

Alias `gt-vue` and `gt-vue/spa` to `gt-vue/testing` in the test runner. Call `initializeGT({ defaultLocale: 'en' })` to render without a plugin or loader. To render a fixed catalog, add `locale: 'fr'` and `translations: { fr: catalog }`. Initialize again to test a different locale.

## Server rendering and hydration

Initialize GT at module scope on both sides. Create a fresh plugin per request.
Use the same locale and serializable snapshot on both sides, even in development:
the server cache may already contain translations missing from local files.

```ts
// Server
import { createGT, getTranslationsSnapshot, parseLocale } from 'gt-vue';

const locale = parseLocale(request);
const translations = await getTranslationsSnapshot(locale);
const state = { locale, translations };
const plugin = createGT(state);
const html = await renderToString(createSSRApp(App).use(plugin));
```

Transfer `state` with your framework's safe serialization mechanism. On the
client, call `createSSRApp(App).use(createGT(state)).mount('#app')`.
A supplied snapshot takes precedence over the browser cache, even when a
failed load produced `{}`. Retry with `plugin.loadTranslations(locale)`.

On the server, use `plugin.getLocale()`, `await plugin.getGT()` and
`await plugin.getMessages()` outside Vue. Only configuration and translations
are shared across requests. Server cache expiry affects future loads, not
the translations a plugin already holds.
