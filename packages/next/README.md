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

## Translating outside components

In components, use `<T>` and the hooks, and in async Server Components `await getGT()` from `gt-next/server`. In browser code outside components, such as an event handler or a store, take what a hook returned: write the message with `msg()` where it is defined, and render it with `m` from `useMessages()` in the component that shows it. This package has no exported `t` or `m`: the locale belongs to the request on the server and to the provider in the browser.

## Experimental translation segments

To choose which App Router pages and layouts send client translations, enable the experiment in `next.config.ts`.

```ts
import { withGTConfig } from 'gt-next/config';

export default withGTConfig(nextConfig, {
  experimentalCompilerOptions: { type: 'swc', compileTimeHash: true },
  experimentalSplitTranslations: 'segments',
});
```

In a server page or a non-root server layout, import `GTSegment` directly and return it as the outermost element of the default function. Use a literal scope and put any conditional content inside it.

```tsx
import { GTSegment } from 'gt-next';

export default function OrdersLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <GTSegment experimentalScope='route'>{children}</GTSegment>;
}
```

A production Turbopack build matches compiled client messages to the chunks the route loads. It annotates only the segments you wrote. Unmarked pages inherit from their nearest eligible layout. The server sends the selected translations with the initial render or navigation, in the request's locale. The original boolean setting `true` still adds boundaries automatically.

By default, `GTProvider` sends the remaining client translations, including messages whose location the build cannot establish. To send those through a separate root segment, use this pair in a Server Component.

```tsx
<GTProvider disableProviderStreaming>
  <GTSegment experimentalScope='root'>{children}</GTSegment>
</GTProvider>
```

Keep the root segment as the provider's only direct child in every locale. For a manual override use `<GTSegment translations={catalog}>` without a scope. Manual translations take precedence over inferred values.

In development and builds without route placement the root supplies the client fallback. Keep client `<T>` imports direct so the compiler can hash them. An uncompiled use of the same message as a compiled `<T>` elsewhere can miss its translation. Per-file `'use cache'`, static rendering, early returns and indirect exports can prevent placement. With Cache Components, keep request-specific locale reads under Suspense.

See the [full documentation](https://generaltranslation.com/docs/next) for guides and API reference.
