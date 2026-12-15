---
'gt-next': minor
'@generaltranslation/react-core': patch
---

Set `experimentalSplitTranslations: 'segments'` in `withGTConfig` with the SWC compiler to choose which Next.js App Router pages and layouts send their own client translations. A production Turbopack build identifies the page or layout from a handwritten `<GTSegment experimentalScope="route">` and leaves the component tree and default export intact. The existing boolean option keeps its automatic behavior.

The nearest marked layout covers unmarked pages. A normal server `GTProvider` supplies the remaining client translations. If you set `disableProviderStreaming`, give the provider a single direct `<GTSegment experimentalScope="root">` child to supply them. A manual `<GTSegment translations={catalog}>` takes precedence over inferred translations in this mode.
