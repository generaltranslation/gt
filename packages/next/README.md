<p align="center">
  <a href="https://generaltranslation.com/docs/next">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://generaltranslation.com/brand/gt-logo-dark.svg">
      <img alt="General Translation" src="https://generaltranslation.com/brand/gt-logo-light.svg" width="100" height="100">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://generaltranslation.com/docs/next"><strong>Documentation</strong></a> · <a href="https://github.com/generaltranslation/gt/issues">Report Bug</a>
</p>

# gt-next

Automatic i18n for Next.js.

## Installation

```bash
npm install gt-next
npm install gt --save-dev
```

## Quick Start

```bash
npx gt init
```

```jsx
import { T } from 'gt-next';

export default function Page() {
  return (
    <T>
      <p>This gets translated automatically.</p>
    </T>
  );
}
```

See the [full documentation](https://generaltranslation.com/docs/next) for guides and API reference.

## Cookie access

By default, `gt-next` reads and writes cookies. To use URL-based locales without General Translation cookies, set `withGTConfig(nextConfig, { cookies: false })`. This disables built-in cookie access in the browser, middleware, and server resolvers. It takes precedence over the runtime controls below.

For runtime control, use both of these where applicable:

- **Browser:** Wrap `GTProvider` in `GTCookies` from `gt-next`. Pass `false` until your app allows cookie access. Enabling it saves the current locale. Disabling it stops reads and writes without deleting existing cookies. A nested wrapper cannot override a disabled ancestor.
- **Middleware:** Pass `cookies: false` or a synchronous request callback to `createNextMiddleware`. Middleware runs before React and cannot see browser state.

```tsx
// In a Client Component, pass the server-rendered GTProvider as children.
'use client';

import { GTCookies } from 'gt-next';
import type { ReactNode } from 'react';

export function Preferences({
  allowed,
  children,
}: {
  allowed: boolean;
  children: ReactNode;
}) {
  return <GTCookies enabled={allowed}>{children}</GTCookies>;
}
```

```ts
import { createNextMiddleware } from 'gt-next/middleware';

export default createNextMiddleware({
  cookies: (request) => request.cookies.get('preferences')?.value === 'yes',
});
```

Runtime controls apply only to their own scope. They do not change server resolvers, Next.js cookie handling, or your own code. Use a URL-based resolver if the server must not consult saved preferences. In v11, also supply a cookie-independent `getRegion` resolver.

With App Router locale routing, the selector can switch via the URL without saving a cookie. Use `prefixDefaultLocale: true` to keep the default locale explicit on subsequent links. Otherwise, smart routing can negotiate an unprefixed URL from the browser language again. With both cookies and smart routing off, unprefixed URLs use the default locale when `prefixDefaultLocale` is off.

If middleware can decline cookies, wrap the provider even when browser access is allowed. With an explicit cookie policy, the App Router selector asks middleware for the target URL with a `HEAD` request instead of trusting a saved routing flag.

Set `localeRouting: false` in `withGTConfig` to skip that request. If you disable routing only in `createNextMiddleware`, middleware answers the request without rendering the page. With both cookies and locale routing off, the app must supply the selected locale across reloads. Region and enable-i18n setters have no URL equivalent and do nothing while cookies are disabled.
