---
'@generaltranslation/react-core-linter': minor
---

`translation-function-placement` is now on for `gt-react`, `gt-react-native` and `gt-next` as well as `gt-tanstack-start`. With the `recommended` config, code that passed before can now report an error:

- `getGT()`, `getMessages()` and `getLocale()` imported from `gt-react` or `gt-react-native` are checked like the ones from `gt-tanstack-start`, and `getRegion()` is checked with them: an error in a component or a hook, which names the hook to use, and at module scope. `getLocale()` from `gt-react-native` is checked only when it visibly has no store key: with one it reads what is saved under the key. The getters of `gt-next`, from `gt-next/server` and `gt-next/compat/server`, are checked at module scope only.
- In an async component of any other package, which can call no hook, the error names the hook to call in a component that it renders.
- An event handler is allowed. So is the callback of any hook other than React's own that run it during render or as an effect (`useMemo()`, `useState()`, `useReducer()`, `useEffect()`, `useLayoutEffect()`, `useInsertionEffect()`, `useImperativeHandle()`, `useSyncExternalStore()`): `useCallback()`, `useActionState()` and a hook of your own can keep it for an event. Before, the callback of every hook but `useCallback()` counted as part of the component.
- The reducer of `useOptimistic()`, the callback of an array method such as `map()` or of `Children.map()`, and a render prop now count as part of the render or the module around them. A render prop is a function that is a child in JSX, or one in an attribute that returns JSX; it is reported wherever its element is made, since it runs when the element is shown.
