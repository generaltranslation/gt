---
'generaltranslation': minor
'gt': patch
'gt-next': patch
'gt-node': patch
'gt-react': patch
'gt-react-native': patch
'gt-svelte': patch
'gt-tanstack-start': patch
'gt-vue': patch
---

Editors now suggest settings for the integration selected by `$schema` in `gt.config.json`. For example, `localeRouting` is available in the Next.js and TanStack Start schemas, and Blood no longer suggests JavaScript runtime options. Editors may flag unsupported top-level settings that previously passed validation. The CLI and SDKs still load existing configurations as before.
