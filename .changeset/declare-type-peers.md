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

Declare the type packages that the published declarations import. The React packages list `@types/react` as an optional peer dependency, from the oldest version their declarations and client components type-check with: 18.2.8 for `gt-react`, `gt-next`, `gt-tanstack-start` and `@generaltranslation/react-core`, 18.2.6 for `gt-rrweb`, and 19.0.0 for `gt-react-native` and `gt-payload`. In a pnpm workspace with `hoist=false` where only the app, not the workspace root, depends on `@types/react`, TypeScript could not find React's types from inside these packages, and with `skipLibCheck` on, component props silently became `any`. `GTProvider` from `gt-react/testing` and `gt-react-native/testing` returns `ReactElement`, where its inferred type needed `@types/react` 19.1. `gt-react-native` lists `@types/babel__core` as a dependency, for the types of `gt-react-native/plugin`. `gt-remark` lists `unified` and `@types/mdast` as dependencies, like other remark plugins. `gt-react` no longer lists `react-dom` as a peer dependency, because it does not import it. No public API changes.
