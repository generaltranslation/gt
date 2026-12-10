/**
 * Different React functions
 */
export const REACT_FUNTIONS = {
  jsx: 'jsx',
  jsxs: 'jsxs',
  jsxDEV: 'jsxDEV',
} as const;
export const REACT_FUNCTION_VALUES = Object.values(REACT_FUNTIONS);
export type ReactFunction = (typeof REACT_FUNCTION_VALUES)[number];

/**
 * Special React components
 */
export const REACT_COMPONENTS = {
  Activity: 'Activity',
  Fragment: 'Fragment',
  Profiler: 'Profiler',
  Suspense: 'Suspense',
  SuspenseList: 'SuspenseList',
  ViewTransition: 'ViewTransition',
} as const;
export const REACT_COMPONENT_VALUES = Object.values(REACT_COMPONENTS);
export type ReactComponent = (typeof REACT_COMPONENT_VALUES)[number];

/**
 * React import sources
 */
export const REACT_IMPORT_SOURCES = {
  JSX_DEV_RUNTIME: 'react/jsx-dev-runtime',
  JSX_RUNTIME: 'react/jsx-runtime',
  REACT: 'react',
} as const;
export type REACT_IMPORT_SOURCES =
  (typeof REACT_IMPORT_SOURCES)[keyof typeof REACT_IMPORT_SOURCES];
