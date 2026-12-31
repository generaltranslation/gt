import {
  REACT_COMPONENTS,
  REACT_FUNCTION_VALUES,
  REACT_IMPORT_SOURCES,
  ReactComponent,
  ReactFunction,
} from './constants';

const REACT_FUNCTION_NAMES: ReadonlySet<string> = new Set(
  REACT_FUNCTION_VALUES
);
const REACT_IMPORT_SOURCE_NAMES: ReadonlySet<string> = new Set(
  Object.values(REACT_IMPORT_SOURCES)
);
const REACT_COMPONENT_NAMES: ReadonlySet<string> = new Set(
  Object.values(REACT_COMPONENTS)
);

/**
 * Check if a function is a React function
 */
export function isReactFunction(name: string): name is ReactFunction {
  return REACT_FUNCTION_NAMES.has(name);
}

/**
 * Check if it's a React import source
 */
export function isReactImportSource(
  name: string
): name is REACT_IMPORT_SOURCES {
  return REACT_IMPORT_SOURCE_NAMES.has(name);
}

/**
 * Check if a component is a React component
 */
export function isReactComponent(name: string): name is ReactComponent {
  return REACT_COMPONENT_NAMES.has(name);
}
