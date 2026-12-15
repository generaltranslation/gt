---
'gt-next': minor
---

Opted-in Next.js SWC builds now write a server-only map of the client translation hashes observed in handwritten segments on supported Turbopack builds. The map can miss other uses of the same translation that emit no hash. Keep provider streaming enabled to avoid missing translations.
