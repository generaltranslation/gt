# Script extraction parity matrix

The Vue script tests port the React extractor's applicable adversarial cases:

- named, aliased, namespace, CommonJS, and TypeScript import-equals imports;
- deep callback aliases, lexical shadowing, reassignment safety, and static
  assignment/destructuring flows;
- direct and configured `t` and `msg` tags, literal `msg()` calls, helper
  aliases, and translator bindings from `useGT()` and `getGT()`;
- Composition API bindings plus Options API `setup` returns, object spreads,
  concise arrows, component registration, and `defineComponent` aliases;
- shared `<script>`/`<script setup>` imports and Vue's digit tag
  normalization;
- Vue JSX/TSX `<T>` trees, namespace members such as `<GT.T>`, runtime-accurate
  Vue Fragment spellings, local ESM re-exports, and statically traceable local
  callback forwarding. Every authored JSX Fragment preserves the same semantic
  boundary as React.Fragment. Direct and nested array expressions preserve
  React's array cardinality, while boolean and null array members follow
  React.Children normalization.

The standalone `t` import belongs to `gt-vue/spa`. Message metadata must be
static. A legacy string call or a non-literal `msg()` argument receives a
diagnostic. Rendering a message with `m()` does not register another source.
