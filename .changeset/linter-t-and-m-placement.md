---
'@generaltranslation/react-core-linter': minor
---

`translation-function-placement` now checks the exported `t` and `m`, and is on for `gt-react`, `gt-react-native` and `gt-next` as well as `gt-tanstack-start`. With the `recommended` config, code that passed before can now report an error:

- In a component or a hook, the exported `t` and `m` are an error that names the hook to use: `useGT()` or `useMessages()` from the same package. They render the locale of the store once: they do not render the component again when it changes, and they do not see a `locale` prop of a `<GTProvider>` above. In an async component, which can call no hook, the error names the hook to call in a component that it renders.
- At module scope they are an error: they render once, and what they rendered does not change with the locale. Write the message with `msg()` and render it with `m()` where it is shown.
- An event handler is allowed. So is the callback of any hook other than React's own that run it during render or as an effect (`useMemo()`, `useState()`, `useReducer()`, `useEffect()`, `useLayoutEffect()`, `useInsertionEffect()`, `useImperativeHandle()`, `useSyncExternalStore()`): `useCallback()`, `useActionState()` and a hook of your own can keep it for an event. Before, the callback of every hook but `useCallback()` counted as part of the component.
- The reducer of `useOptimistic()`, the callback of an array method such as `map()` or of `Children.map()`, and a render prop now count as part of the render or the module around them, for the getters as well. A render prop is a function that is a child in JSX, or one in an attribute that returns JSX; it is reported wherever its element is made, since it runs when the element is shown.
- A tag that a `const` keeps from `t({ context })` is checked as `t` is.
- `getGT()`, `getMessages()` and `getLocale()` imported from `gt-react` or `gt-react-native` are checked like the ones from `gt-tanstack-start`, and `getRegion()` is checked with them. `getLocale()` from `gt-react-native` is checked only when it visibly has no store key: with one it reads what is saved under the key. The getters of `gt-next`, from `gt-next/server` and `gt-next/compat/server`, are checked at module scope only.

New `spa` option, for an app set up with `initializeGTSPA()`, which reloads the page to change locale: it allows the exported `t` and `m` at module scope and in components.

```js
'@generaltranslation/react-core-linter/translation-function-placement': ['error', { spa: true }]
```
