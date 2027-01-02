import type { VariableType } from '@generaltranslation/format';

/**
 * Different gt components
 */
export const GT_COMPONENT_TYPES = {
  T: 'T',
  Tx: 'Tx',
  Var: 'Var',
  Currency: 'Currency',
  DateTime: 'DateTime',
  RelativeTime: 'RelativeTime',
  Num: 'Num',
  N: 'N',
  Derive: 'Derive',
  Select: 'Select',
  Plural: 'Plural',
  Ordinal: 'Ordinal',
  LocaleSelector: 'LocaleSelector',
  GtInternalTranslateJsx: 'GtInternalTranslateJsx',
  GtInternalVar: 'GtInternalVar',
  GtInternalNum: 'GtInternalNum',
  GtInternalCurrency: 'GtInternalCurrency',
  GtInternalDateTime: 'GtInternalDateTime',
} as const;
export type GT_COMPONENT_TYPES =
  (typeof GT_COMPONENT_TYPES)[keyof typeof GT_COMPONENT_TYPES];

/**
 * Other GT functions
 */
export const GT_OTHER_FUNCTIONS = {
  derive: 'derive',
  GtInternalRuntimeTranslateJsx: 'GtInternalRuntimeTranslateJsx',
} as const;
export type GT_OTHER_FUNCTIONS =
  (typeof GT_OTHER_FUNCTIONS)[keyof typeof GT_OTHER_FUNCTIONS];

/**
 * All gt functions and components
 */
export type GT_ALL_FUNCTIONS = GT_OTHER_FUNCTIONS | GT_COMPONENT_TYPES;

/**
 * GT import sources
 */
export const GT_IMPORT_SOURCES = {
  GT_NEXT: 'gt-next',
  GT_NEXT_SERVER: 'gt-next/server',
  GT_REACT: 'gt-react',
  GT_REACT_CORE_COMPONENTS: '@generaltranslation/react-core/components',
  GT_REACT_CORE_COMPONENTS_RSC: '@generaltranslation/react-core/components-rsc',
  GT_REACT_NATIVE: 'gt-react-native',
  GT_I18N: 'gt-i18n',
  GT_TANSTACK_START: 'gt-tanstack-start',
} as const;
export type GT_IMPORT_SOURCES =
  (typeof GT_IMPORT_SOURCES)[keyof typeof GT_IMPORT_SOURCES];

/**
 * Select control props — not translatable content.
 * `value` is the selector key; `data-*` props are HTML attributes ignored at runtime.
 * `data-*` is handled as a prefix check, not listed here.
 */
export const SELECT_CONTROL_PROPS = new Set(['value']);

/**
 * Plural control props — not translatable content.
 * `n` is the count, and `_locale` the locale the server components take.
 */
export const PLURAL_CONTROL_PROPS = new Set(['n', '_locale']);

/**
 * Removed in v12, and only recognized to warn about it.
 */
export const REMOVED_BRANCH_COMPONENT = 'Branch';

/**
 * Option keys the compiler writes into injected calls
 */
export const TRANSLATION_OPTION_KEYS = {
  $id: '$id',
  $context: '$context',
  $_hash: '$_hash',
  $requiresReview: '$requiresReview',
} as const;

/**
 * The variable components, each with the type its variable is stored as
 */
export const VARIABLE_COMPONENT_TYPES = {
  [GT_COMPONENT_TYPES.Var]: 'v',
  [GT_COMPONENT_TYPES.GtInternalVar]: 'v',
  [GT_COMPONENT_TYPES.Num]: 'n',
  [GT_COMPONENT_TYPES.GtInternalNum]: 'n',
  [GT_COMPONENT_TYPES.Currency]: 'c',
  [GT_COMPONENT_TYPES.GtInternalCurrency]: 'c',
  [GT_COMPONENT_TYPES.DateTime]: 'd',
  [GT_COMPONENT_TYPES.GtInternalDateTime]: 'd',
  [GT_COMPONENT_TYPES.RelativeTime]: 'rt',
  [GT_COMPONENT_TYPES.N]: '#',
} as const satisfies Partial<Record<GT_COMPONENT_TYPES, VariableType>>;

export type VariableComponent = keyof typeof VARIABLE_COMPONENT_TYPES;
