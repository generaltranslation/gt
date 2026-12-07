---
'gt-react': major
'gt-next': major
---

**Breaking:** an entry exports a function only where it can run. These entries had a placeholder that only threw, and no longer export the name:

- `gt-react`'s server entry: `initializeGTSPA()` and `createOrUpdateBrowserConditionStore()`, which set up a browser.
- `gt-next`'s browser entry and its `react-server` entry: `parseLocale()`, `withGTServerSideProps()` and `withGTStaticProps()`, which run on the Pages Router's server. The `react-server` entry also drops `getTranslationsSnapshot()`, and `gt-next/compat` drops the same two wrappers from both.

A Pages Router page keeps importing the three from `gt-next`: Next.js removes `getServerSideProps` and `getStaticProps` from the browser bundle, with the imports only they use. Code that called one of these in the wrong runtime threw GT's error at the call. A static `import` of the name now fails when the module is linked, with the bundler's message, and a `require()` gives `undefined`.

The declarations still have every name. `gt-next`'s `browser` condition now reads the declarations its server entry shares, so a page type-checks the server functions it imports under `customConditions: ["browser"]` too, and its `react-server` entries keep the `WithGTServerSideProps` and `WithGTStaticProps` types.
