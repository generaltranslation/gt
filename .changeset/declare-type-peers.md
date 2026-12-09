---
'@generaltranslation/react-core': patch
'gt-react': patch
'gt-next': patch
'gt-tanstack-start': patch
'gt-react-native': patch
'gt-rrweb': patch
'gt-payload': patch
'gt-sanity': patch
'gt-remark': patch
---

Declare the type packages that the published declarations import. The React packages list `@types/react` as an optional peer dependency. In a pnpm workspace with `hoist=false` where only the app, not the workspace root, depends on `@types/react`, TypeScript could not find React's types from inside these packages, and with `skipLibCheck` on, component props silently became `any`. `gt-remark` lists `unified` and `@types/mdast` as dependencies, like other remark plugins. `gt-react` no longer lists `react-dom` as a peer dependency, because it does not import it. No public API changes.
