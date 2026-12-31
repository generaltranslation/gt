/**
 * A list of all the libraries names supported by the CLI
 */
export const Libraries = {
  GT_REACT: 'gt-react',
  GT_NEXT: 'gt-next',
  GT_REACT_NATIVE: 'gt-react-native',
  GT_NODE: 'gt-node',
  GT_I18N: 'gt-i18n',
  GT_REACT_CORE: '@generaltranslation/react-core',
  GT_TANSTACK_START: 'gt-tanstack-start',
  GT_VUE: 'gt-vue',
  GT_SVELTE: 'gt-svelte',
  GT_FLASK: 'gt-flask',
  GT_FASTAPI: 'gt-fastapi',
  GT_BLOOD: 'gt-blood',
} as const;

/**
 * A list of all the libraries that support the CLI
 */
export const GT_LIBRARIES = [
  Libraries.GT_REACT,
  Libraries.GT_NEXT,
  Libraries.GT_REACT_NATIVE,
  Libraries.GT_NODE,
  Libraries.GT_I18N,
  Libraries.GT_REACT_CORE,
  Libraries.GT_TANSTACK_START,
  Libraries.GT_SVELTE,
  Libraries.GT_FLASK,
  Libraries.GT_FASTAPI,
  Libraries.GT_BLOOD,
] as const;
export type GTLibrary = (typeof GT_LIBRARIES)[number] | typeof Libraries.GT_VUE;

/** The GT runtimes whose `/vite` plugin passes credentials to the app. */
export type ViteCredentialsRuntime =
  | typeof Libraries.GT_REACT
  | typeof Libraries.GT_VUE
  | typeof Libraries.GT_SVELTE;

/** Whether an import source is one of `pkgs` or a subpath of one. */
export function isGTImportSource(
  source: string,
  pkgs: readonly GTLibrary[]
): boolean {
  return pkgs.some((pkg) => source === pkg || source.startsWith(`${pkg}/`));
}

/**
 * Libraries that support inline translation
 */
export const INLINE_LIBRARIES = [
  Libraries.GT_REACT,
  Libraries.GT_NEXT,
  Libraries.GT_NODE,
  Libraries.GT_REACT_NATIVE,
  Libraries.GT_REACT_CORE,
  Libraries.GT_TANSTACK_START,
  Libraries.GT_VUE,
  Libraries.GT_SVELTE,
  Libraries.GT_I18N,
  Libraries.GT_FLASK,
  Libraries.GT_FASTAPI,
  Libraries.GT_BLOOD,
] as const;
export type InlineLibrary = (typeof INLINE_LIBRARIES)[number];

export function isInlineLibrary(lib: string): lib is InlineLibrary {
  return (INLINE_LIBRARIES as readonly string[]).includes(lib);
}

/** Returns the framework-specific label for the shared inline GTJSON file. */
export function getInlineElementsLabel(
  inlineLibrary?: InlineLibrary
): 'Vue Elements' | 'Svelte Elements' | 'React Elements' | 'Blood Messages' {
  if (inlineLibrary === Libraries.GT_BLOOD) return 'Blood Messages';
  if (inlineLibrary === Libraries.GT_VUE) return 'Vue Elements';
  if (inlineLibrary === Libraries.GT_SVELTE) return 'Svelte Elements';
  return 'React Elements';
}

/**
 * Libraries that support react primitives
 */
export const REACT_LIBRARIES = [
  Libraries.GT_NEXT,
  Libraries.GT_REACT,
  Libraries.GT_REACT_NATIVE,
  Libraries.GT_REACT_CORE,
  Libraries.GT_TANSTACK_START,
] as const;
export type ReactLibrary = (typeof REACT_LIBRARIES)[number];

/**
 * Node/server-side libraries
 */
export const NODE_LIBRARIES = [Libraries.GT_NODE, Libraries.GT_I18N] as const;

/**
 * Python libraries
 */
export const PYTHON_LIBRARIES = [
  Libraries.GT_FLASK,
  Libraries.GT_FASTAPI,
] as const;
export type PythonLibrary = (typeof PYTHON_LIBRARIES)[number];

export function isPythonLibrary(lib: string): lib is PythonLibrary {
  return (PYTHON_LIBRARIES as readonly string[]).includes(lib);
}

/**
 * A mapping of each library to their upstream dependencies for filtering imports
 */
export const GT_LIBRARIES_UPSTREAM: Record<GTLibrary, GTLibrary[]> = {
  [Libraries.GT_NEXT]: [
    Libraries.GT_I18N,
    Libraries.GT_REACT_CORE,
    Libraries.GT_REACT,
    Libraries.GT_NEXT,
    Libraries.GT_NODE, // server code in the same app, such as emails
  ],
  [Libraries.GT_REACT]: [
    Libraries.GT_I18N,
    Libraries.GT_REACT_CORE,
    Libraries.GT_REACT,
    Libraries.GT_REACT_NATIVE, // allow for cross-library compatibility (gt-react/gt-react-native only)
    Libraries.GT_NODE, // server code in the same app, such as emails
  ],
  [Libraries.GT_REACT_NATIVE]: [
    Libraries.GT_I18N,
    Libraries.GT_REACT_CORE,
    Libraries.GT_REACT_NATIVE,
    Libraries.GT_REACT, // allow for cross-library compatibility (gt-react/gt-react-native only)
  ],
  [Libraries.GT_NODE]: [Libraries.GT_I18N, Libraries.GT_NODE],
  [Libraries.GT_REACT_CORE]: [Libraries.GT_I18N, Libraries.GT_REACT_CORE],
  [Libraries.GT_TANSTACK_START]: [
    Libraries.GT_I18N,
    Libraries.GT_REACT_CORE,
    Libraries.GT_REACT,
    Libraries.GT_TANSTACK_START,
    Libraries.GT_NODE, // server code in the same app, such as emails
  ],
  [Libraries.GT_VUE]: [Libraries.GT_I18N, Libraries.GT_VUE],
  [Libraries.GT_SVELTE]: [Libraries.GT_I18N, Libraries.GT_SVELTE],
  [Libraries.GT_I18N]: [Libraries.GT_I18N],
  [Libraries.GT_FLASK]: [Libraries.GT_FLASK],
  [Libraries.GT_FASTAPI]: [Libraries.GT_FASTAPI],
  [Libraries.GT_BLOOD]: [Libraries.GT_BLOOD],
} as const;
