---
'gt-next': minor
---

Server Components can pass `_experimentalSegmentId` to `<GTSegment>` to select translations from the server cache. With no segment map, the reserved `HOISTED` segment sends the full locale catalog and other IDs send nothing. Explicit `translations` take precedence.
