---
'gt-next': minor
---

Set `experimentalSplitTranslations: 'segments'` in `withGTConfig` with the SWC compiler to choose which Next.js App Router pages and layouts send their own client translations. A production Turbopack build identifies the page or layout from a handwritten `<GTSegment experimentalScope="route">` and leaves the component tree and default export intact. The existing boolean option keeps its automatic behavior.

The nearest marked layout covers unmarked pages. A normal server `GTProvider` supplies the remaining client translations. If you set `disableProviderStreaming`, place `<GTSegment experimentalScope="root">` around the subtree that needs them. The nearest segment supplies the value for overlapping keys.
