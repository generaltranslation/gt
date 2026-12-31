/**
 * Analysis utilities for identifying GT components and functions
 */

import {
  GT_COMPONENT_TYPES,
  GT_IMPORT_SOURCES,
  VARIABLE_COMPONENT_TYPES,
  type VariableComponent,
} from './constants';
import type { BranchElementName } from '@generaltranslation/format/internal';

const GT_COMPONENT_NAMES: ReadonlySet<string> = new Set(
  Object.values(GT_COMPONENT_TYPES)
);
const GT_IMPORT_SOURCE_NAMES: ReadonlySet<string> = new Set(
  Object.values(GT_IMPORT_SOURCES)
);

/**
 * Check if a name is a GT component
 * @param name - The name to check
 * @returns True if the name is a GT component
 */
export function isGTComponent(name: string): name is GT_COMPONENT_TYPES {
  return GT_COMPONENT_NAMES.has(name);
}

/**
 * Check if a component name matches known gt-next translation components
 */
export function isTranslationComponent(
  name: string
): name is
  | typeof GT_COMPONENT_TYPES.T
  | typeof GT_COMPONENT_TYPES.GtInternalTranslateJsx {
  return (
    name === GT_COMPONENT_TYPES.T ||
    name === GT_COMPONENT_TYPES.GtInternalTranslateJsx
  );
}

/**
 * Check if a component name matches known gt-next variable components
 */
export function isVariableComponent(name: string): name is VariableComponent {
  return Object.prototype.hasOwnProperty.call(VARIABLE_COMPONENT_TYPES, name);
}

/**
 * Check if a name is a GT derive component
 */
export function isDeriveComponent(name: string): name is GT_COMPONENT_TYPES {
  return name === GT_COMPONENT_TYPES.Derive;
}

/**
 * Check if a name is a GT plural component: a Plural or an Ordinal
 */
export function isPluralComponent(name: string | null): boolean {
  return (
    name === GT_COMPONENT_TYPES.Plural || name === GT_COMPONENT_TYPES.Ordinal
  );
}

/**
 * Check if a name is a GT branch component
 */
export function isBranchComponent(name: string): name is BranchElementName {
  return name === GT_COMPONENT_TYPES.Select || isPluralComponent(name);
}

/**
 * Check if it's a GT import source
 */
export function isGTImportSource(name: string): name is GT_IMPORT_SOURCES {
  return GT_IMPORT_SOURCE_NAMES.has(name);
}
