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

## Experimental route catalogs

In a Next.js 16 App Router project, install matching versions of `gt-next` and the `gt` CLI. Enable splitting in `next.config.ts` with `withGTConfig(nextConfig, { experimentalSplitTranslations: 'segments' })`.

In a server component shared by all routes, put the root segment inside the existing provider.

```tsx
<GTProvider disableProviderStreaming>
  <GTSegment experimentalScope='root'>{children}</GTSegment>
</GTProvider>
```

To split the orders section, wrap the return value of `app/orders/layout.tsx`.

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

In production Turbopack builds, the compiler follows imports from pages, layouts and related UI, including literal dynamic imports. Each route sends keys its ancestors have not already supplied. Unmarked pages inherit the nearest marked layout. The root sends the remaining keys, including entries absent from the current extraction. Development and webpack serve the full catalog at the root.

Messages declared with `msg()` or a `msg` tagged template stay in the root catalog because `m` can render them anywhere. For example, declare `const label = msg('Order details')` and render `m(label)` with `m` from `useMessages()`. Passing a bare string to `m` does not declare a message for extraction. For text that belongs to one route, use `<T>` or the tag returned by `useGT()` or `getGT()`.

For the smallest catalogs, use named variables in tagged templates and expose JSX source from workspace packages. If the compiler cannot determine a callback's exact translation, it keeps known variants that match the message tree. As a fallback, it expands static `part` fragments and matches the surrounding text and placeholder positions. A dynamic `derive()` value can match several translations.

For compiled or re-exported `<T>` components, the loader follows namespace imports and destructuring to find a known hash or literal text. If it cannot identify the content, the build reports the module and line so you can expose the original JSX.

Use a direct named import from `gt-next` and a single outer return in the default-exported server page or nested layout. Keep request-dependent locale reads under Suspense when using Cache Components. A segment only provides translations to its React descendants. Put shared messages in a module imported by an enclosing layout when they also render elsewhere, such as a global toast. For custom ownership, keep using `<GTSegment translations={...}>`.

## Translating outside components

In components, use `<T>` and the hooks, and in async Server Components `await getGT()` from `gt-next/server`. In browser code outside components, such as an event handler or a store, take what a hook returned: write the message with `msg()` where it is defined, and render it with `m` from `useMessages()` in the component that shows it. This package has no exported `t` or `m`: the locale belongs to the request on the server and to the provider in the browser.

See the [full documentation](https://generaltranslation.com/docs/next) for guides and API reference.
