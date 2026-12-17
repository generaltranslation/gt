import { GT_MESSAGE_HELPER_NAMES } from 'generaltranslation/internal';

export const componentNames = [
  'T',
  'Var',
  'Num',
  'N',
  'DateTime',
  'RelativeTime',
  'Currency',
  'Plural',
  'Ordinal',
  'Select',
] as const;

export const GT_SPA_EXPORT_NAMES = ['t'] as const;
export const GT_EXPORT_NAMES = [
  ...componentNames,
  ...GT_MESSAGE_HELPER_NAMES.filter((name) => name !== 't'),
  'createGT',
  'useMessages',
  'getMessages',
];

export const GT_ALL_EXPORT_NAMES = [...GT_EXPORT_NAMES, ...GT_SPA_EXPORT_NAMES];

/** Package roots that can expose GT-shaped names but never gt-vue values. */
const KNOWN_NON_VUE_GT_RUNTIME_PACKAGES = [
  '@generaltranslation/react-core',
  'gt-i18n',
  'gt-next',
  'gt-node',
  'gt-react',
  'gt-react-native',
  'gt-svelte',
  'gt-tanstack-start',
] as const;

/**
 * Identifies an official GT runtime whose exports are ordinary to gt-vue.
 *
 * Package subpaths retain the identity of their package root. Explicitly
 * classifying these imports prevents a mixed-framework scan from treating a
 * React or server API named `T`, `msg`, `t`, or `useGT` as an unresolved gt-vue
 * alias. Unknown packages and application aliases remain unresolved so the
 * analyzer can continue to fail closed for custom gt-vue reexports.
 */
export function isKnownNonVueGTRuntime(source: string): boolean {
  return KNOWN_NON_VUE_GT_RUNTIME_PACKAGES.some(
    (packageName) =>
      source === packageName || source.startsWith(`${packageName}/`)
  );
}

export type VueRuntimeModule = 'gt-vue' | 'gt-vue/spa' | 'vue' | 'gt-i18n';

export function isGTVueModule(
  source: string | undefined
): source is Exclude<VueRuntimeModule, 'vue' | 'gt-i18n'> {
  return source === 'gt-vue' || source === 'gt-vue/spa';
}
