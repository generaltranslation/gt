---
'gt-next': patch
---

The Next.js SWC plugin now hashes literal `children` props, static text in local `T` aliases and React element calls, and more same-file `useGT()` templates. With the experimental hash manifest enabled, static `msg` templates also carry a hash so their translations stay available outside a segment.
