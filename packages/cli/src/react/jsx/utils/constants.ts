import type { VariableType } from '@generaltranslation/format';

export const DERIVE_FUNCTION = 'derive';
export const MSG_REGISTRATION_FUNCTION = 'msg';
export const T_REGISTRATION_FUNCTION = 't';
export const INLINE_TRANSLATION_HOOK = 'useGT';
export const INLINE_TRANSLATION_HOOK_ASYNC = 'getGT';
export const TRANSLATION_COMPONENT = 'T';
export const DERIVE_COMPONENT = 'Derive';
export const SELECT_COMPONENT = 'Select';
/** Removed in v12, and only recognized to warn about it. */
export const BRANCH_COMPONENT = 'Branch';
export const DEFAULT_GT_IMPORT_SOURCE = 'gt-react';
export const INTERNAL_TRANSLATION_COMPONENT = 'GtInternalTranslateJsx';
export const INTERNAL_VAR_COMPONENT = 'GtInternalVar';

export const VARIABLE_TYPES: Readonly<Record<string, VariableType>> = {
  Var: 'v',
  [INTERNAL_VAR_COMPONENT]: 'v',
  Num: 'n',
  DateTime: 'd',
  RelativeTime: 'rt',
  Currency: 'c',
  N: '#',
};
export const PLURAL_COMPONENT = 'Plural';
export const ORDINAL_COMPONENT = 'Ordinal';
/** `<Plural>` and `<Ordinal>` are read alike; only the stored transformation differs. */
export const PLURAL_COMPONENTS = new Set<string | undefined>([
  PLURAL_COMPONENT,
  ORDINAL_COMPONENT,
]);

// GT translation functions
export const GT_TRANSLATION_FUNCS = [
  DERIVE_FUNCTION,
  TRANSLATION_COMPONENT,
  DERIVE_COMPONENT,
  ...Object.keys(VARIABLE_TYPES),
  SELECT_COMPONENT,
  BRANCH_COMPONENT,
  INTERNAL_TRANSLATION_COMPONENT,
  PLURAL_COMPONENT,
  ORDINAL_COMPONENT,
];

export const GT_ATTRIBUTES = [
  'id',
  'context',
  'maxChars',
  'requiresReview',
] as const;

// Data attribute prefix injected by build tools
export const DATA_ATTR_PREFIX = 'data-' as const;

/** Select control props — not translatable content. */
export const SELECT_CONTROL_PROPS = new Set(['value']);

/** Plural control props — not translatable content: the count, and the locale the server components take. */
export const PLURAL_CONTROL_PROPS = new Set(['n', '_locale']);
