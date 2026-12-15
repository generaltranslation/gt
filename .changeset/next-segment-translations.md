---
'gt-next': minor
---

Server Components can pass `_experimentalSegmentId` to `<GTSegment>` to select a precomputed table from `<distDir>/server/segments.<locale>.json` in the Next.js Node runtime. Missing files or IDs yield an empty table, including for the reserved `HOISTED` ID. Explicit `translations` take precedence. Generating these files remains separate work.
