import {
  INVALID_IDENTIFIERS,
  InvalidIdentifier,
  OTHER_IDENTIFIERS,
  OtherIdentifier,
} from './constants';

const OTHER_IDENTIFIER_NAMES: ReadonlySet<string> = new Set(
  Object.values(OTHER_IDENTIFIERS)
);
const INVALID_IDENTIFIER_NAMES: ReadonlySet<string> = new Set(
  INVALID_IDENTIFIERS
);

/**
 * Checks if the string is an other identifier
 */
export function isOtherIdentifier(name: string): name is OtherIdentifier {
  return OTHER_IDENTIFIER_NAMES.has(name);
}

/**
 * Checks if the string is an invalid identifier
 */
export function isInvalidIdentifier(name: string): name is InvalidIdentifier {
  return INVALID_IDENTIFIER_NAMES.has(name);
}
