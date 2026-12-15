---
'gt-next': minor
---

Server Components can pass `_experimentalSegmentId` to `<GTSegment>` to select a precomputed table from `<distDir>/server/segments.<locale>.json` in the Next.js Node runtime. Missing IDs in a valid file yield an empty table, including for the reserved `HOISTED` ID. If the file is missing, unreadable, malformed or unavailable on Edge, an explicit `HOISTED` segment sends the full locale from the normal translation loader. Other IDs still return empty tables. A bare `<GTSegment>` renders its children with an empty table and skips the lookup. Explicit `translations` take precedence, including `{}`.
