---
'gt-next': minor
---

With `experimentalSplitTranslations: true`, a Turbopack production build of the App Router also sends a translation with the page or layout that uses it, in its server render and in the RSC payload of a client-side navigation to it, instead of from the root layout's `GTProvider` on every page. As before, the translations of `<T>` that only server components render are not sent to the client at all.

The SWC plugin wraps a server `page` file, and a server `layout` file below the root layout that has a page below it, in a server component that sends it its translations when:

- its default export is a function written in that file: `export default function` whose name the file never reassigns, `export default` an arrow or function expression, or `export default Page` where `Page` is declared in that file with `function`, or with `const` or `let` set to an arrow or function expression;
- it exports no `dynamic`, or exports `const dynamic` set to the string literal `'auto'` or `'force-dynamic'`;
- it is not a `'use client'` file;
- no folder above it in the app directory is a private folder (its name starts with `_`), which Next.js does not route.

Any other page or layout is not wrapped: an imported or computed default export (`export default withAuth(Page)`), `export { Page as default }`, a class, or a file that exports `dynamic` in any other way (`'force-static'`, `'error'`, a template literal, a variable, a re-export).

After compiling, the build gives each wrapped page and layout the translations of the compiled client `<T>` in the client chunks its own entry loads, less those a wrapped layout around it already sends. A component that two pages share is sent with each of them, and one that a layout renders is sent once, with the layout. What an `error`, `loading`, `template` or `not-found` file loads, or a page or layout that is not wrapped, is sent by the nearest wrapped layout around that file; for such a file directly in a parallel route's folder (`@slot/error`), that is a layout above the slot, whose own layout is not rendered with the slot's `default` file. A page or layout gets its translations only when the build finds its wrapper, written for that file, in the server files of every route that renders it.

Every other translation stays with the root layout's `GTProvider`: the translations of `msg` templates and of `t` templates the SWC plugin does not hash, of what the root layout and the `error`, `not-found` and other files beside it render, of what a `default` file renders, and of what chunks loaded lazily on the client render (`next/dynamic` or `React.lazy` in a client component). A component that a server component loads with `next/dynamic` is sent with the page or layout that loads it. The build gives nothing to a page that can render with a `page`, `layout`, `default` or `template` file, outside private folders, that can make it static, nor to the layouts around that page, while other pages and layouts still get theirs. Such a file can make a page static when it exports `dynamic` in any way other than `const dynamic` set to the string literal `'auto'` or `'force-dynamic'`, or has an `export *`, `module.exports` or a `\u` escape of a letter of `dynamic`. A wrapped page or layout reads the request, so in any other app it never renders without one. It sends its translations only in the locale it renders, so no payload carries a second language.

A page or layout gives its translations to the client components below it as `<GTSegment>` does, and to any `GTProvider` that a client component renders below it. Once it has rendered in the browser, an element it hands to a component above it, such as a toast or a dialog in the root layout, renders translated too.

The build reads which client chunks each page loads from the client reference manifests the way Next.js does, so it works with the manifests of Next.js 16.5 as with earlier ones. When it cannot read one, it warns, naming the file, and sends nothing with a page or layout.

`<GTProvider disableProviderStreaming>` sends client components none of the translations the build leaves with the root layout, such as those of `msg` templates or of lazily loaded chunks, so they render their source text. gt-next warns once when a `GTProvider` sets it in a build with this option: use one or the other.

A `page` file that can make its page static keeps only the pages at its own URL in the root layout's set, while a `layout`, `default` or `template` file keeps every page below it there. The build warns, naming the file, when a client `<T>` hashed as it renders makes it send every translation, and when it cannot load the Next.js internals it reads to find the pages and layouts, in which case it wraps none.

A webpack build sends nothing with a page or layout, and `next dev` wraps none. Neither does a static export (`output: 'export'`), which renders every page without a request. A file with a `'use cache'` function is not wrapped, because Next.js passes a cached page or layout its props in its own way.

Known limitation: a client `<T>` the GT compiler does not hash (`T` reached through a re-export or a local alias, or rendered with `createElement`) can render its source text when a compiled `<T>` with the same content is sent with another page or layout.

Known limitation: an element a page hands to a component outside it, such as a toast host in a layout, is translated in the locale it was shown in; if the locale changes while it is still on screen, it shows its source text until that page renders again.

Known limitation: inside a page or layout, the translations the build placed with it take precedence over those of a `<GTSegment>` rendered around it.
