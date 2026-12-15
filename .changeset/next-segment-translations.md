---
'gt-next': minor
---

Server Components can pass `_experimentalSegmentId` to `<GTSegment>` to select a precomputed table from `<distDir>/server/segments.<locale>.json` in the Next.js Node runtime. Without a file, only `HOISTED` sends the full locale catalog. Explicit `translations` take precedence. Generating these files remains separate work.
