/**
 * Special identifiers
 * TODO: add tracking for these identifiers
 */
export const OTHER_IDENTIFIERS = {
  UNDEFINED: 'undefined',
  NAN: 'NaN',
  INFINITY: 'Infinity',
  OBJECT: 'Object',
  ARRAY: 'Array',
  STRING: 'String',
  NUMBER: 'Number',
  BOOLEAN: 'Boolean',
  CONSOLE: 'console',
  WINDOW: 'window',
  DOCUMENT: 'document',
  GLOBAL: 'global',
} as const;

export type OtherIdentifier =
  (typeof OTHER_IDENTIFIERS)[keyof typeof OTHER_IDENTIFIERS];

/**
 * List of invalid identifiers (cause runtime error but no build error)
 */
export const INVALID_IDENTIFIERS = [
  OTHER_IDENTIFIERS.CONSOLE,
  OTHER_IDENTIFIERS.WINDOW,
  OTHER_IDENTIFIERS.DOCUMENT,
  OTHER_IDENTIFIERS.GLOBAL,
] as const;

export type InvalidIdentifier = (typeof INVALID_IDENTIFIERS)[number];
