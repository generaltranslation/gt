---
'gt-next': minor
---

Server Components can pass `_experimentalSegmentId` to `<GTSegment>` to select a precomputed table from `<distDir>/server/segments.<locale>.json` in the Next.js Node runtime. Missing files or IDs yield an empty table, including for the reserved `HOISTED` ID. A bare `<GTSegment>` renders its children with an empty table and skips the lookup. Explicit `translations` take precedence, including `{}`. Generating these files remains separate work.
