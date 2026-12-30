<p align="center">
  <a href="https://generaltranslation.com" target="_blank">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://generaltranslation.com/brand/gt-logo-dark.svg">
      <img src="https://generaltranslation.com/brand/gt-logo-light.svg" alt="General Translation" width="100" height="100">
    </picture>
  </a>
</p>

# Next.js translation splitting

This App Router example uses the experimental translation splitting feature in `gt-next`. Open a reading preferences page, then request a preview to see which French translations load at each step. Both catalogs are checked in. No API key or translation service is needed.

## Quick start

Start at the repository root in a fresh checkout containing this example. Use Node.js 24, pnpm 10.20.0, and Rust with the `wasm32-wasip1` target to build the local packages. The install command keeps dependencies inside the workspace so Turbopack can resolve them.

```sh
rustup target add wasm32-wasip1
pnpm --config.enable-global-virtual-store=false --filter 'next-translation-chunks...' --filter gt-libraries install --frozen-lockfile
pnpm exec turbo run build --filter=gt --filter=gt-next
pnpm --filter next-translation-chunks build
pnpm --filter next-translation-chunks start
```

Open [localhost:3000](http://localhost:3000). Use a production build to observe splitting. Development mode loads the full catalog.

## See what loads

1. Select **Français**. This reloads the document using the French catalog. In the browser network panel, inspect the home page response. It includes **Lisez à votre façon** and omits **Préférences de lecture**.
2. Select **Ouvrir les réglages**. The settings layout supplies the heading and the page supplies the controls. Both navigation links disable prefetch so the route request is easy to spot.
3. Select **Afficher l’aperçu**. Look for a JSON request under `/_next/static/gt/` containing **Au lever du soleil, les collines ont pris la couleur du miel.** Hide and reopen the preview. It reuses the loaded translation.
4. Select **English**, then **Show preview**. English is the source language, so it needs no translation pack.

## Follow the code

- [Build configuration](next.config.mjs) sets `autoInject: true` in the options for `withTranslationChunks` during the production Turbopack build. The [build script](package.json) runs `gt extract` first, using the paths in [gt.config.json](gt.config.json).
- The [root layout](app/layout.tsx) keeps `<GTProvider disableProviderStreaming>` and its `<GTSegment id="HOISTED">` child. The deferred title in [Navigation](app/Navigation.tsx) stays available across pages.
- The [home page](app/page.tsx), [settings layout](app/settings/layout.tsx), and [settings page](app/settings/page.tsx) export their Server Components directly with `export default function`. The build wraps each result in a translation segment and uses the file path without its extension as the ID.
- [Preferences](app/settings/Preferences.tsx) renders the [lazy preview](app/settings/Preview.tsx) only after a click. The build associates its dynamic import with the preview translation.

After editing messages, run `pnpm --filter next-translation-chunks exec gt generate`, update [the French catalog](translations/fr.json), and rebuild. The [setup guide](<../../docs/en-US/react/v12/(frameworks)/nextjs/splitting-translations-by-route.mdx>) explains how to apply this pattern to your own app.
