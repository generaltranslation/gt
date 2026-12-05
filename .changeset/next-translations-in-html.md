---
'gt-next': minor
---

Add the `experimentalTranslationsInHtml` option to `withGTConfig()`. With it on, the App Router `<GTProvider>` sends the locale's translations to the browser once, as a JSON data block in the HTML document, instead of as a prop in the React Server Components payload. Next.js stores that payload several times per prerendered page (in the HTML, the `.rsc` file and its segment files) and sends it on every client navigation, so pages and navigations in translated locales get much smaller.

```ts
// next.config.ts
export default withGTConfig(nextConfig, {
  experimentalTranslationsInHtml: true,
});
```

Navigations within a locale stay client-side. A change to a locale whose translations the page does not have, such as `setLocale()` or a link to another locale's route, loads a new document. `<GTProvider>` must be server rendered, and `router.refresh()` does not update the translations a page already has. The option is off by default, and the Pages Router is unaffected.
