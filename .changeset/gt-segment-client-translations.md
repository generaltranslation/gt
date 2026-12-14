---
'@generaltranslation/react-core': patch
'gt-react': patch
'gt-react-native': patch
'gt-next': patch
'gt-tanstack-start': patch
---

Add `GTSegment` under `/experimental` to provide hash-keyed translations to a route or subtree inside `GTProvider`. Pass `locale` and `translations` to each segment. In `gt-next`, the segment reads the locale automatically. Its App Router `GTProvider` now accepts `disableProviderStreaming` to skip sending the full translation catalog to the browser. Dictionaries and server component translations remain available.
