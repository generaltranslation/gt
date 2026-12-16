---
'gt-react': patch
'gt-next': patch
'gt-tanstack-start': patch
---

Next.js App Router and TanStack Start now render the translations they supply directly, so bundlers can drop the self-loading provider. The public `GTProvider` still loads translations when none are supplied.
