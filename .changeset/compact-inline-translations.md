---
'gt-next': minor
---

Set `experimentalTransport: { compactInline: true }` in `withGTConfig()` to reduce the size of large translation tables sent by Server Components in production. `GTProvider` and `GTSegment` keep their existing props. The option trades server encoding and client decoding time for smaller inline payloads and is off by default.
