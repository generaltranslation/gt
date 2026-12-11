import { Dictionary, FlattenedDictionary } from '../../types/data.js';
import { logErrorAndExit } from '../../console/logging.js';

const createDuplicateKeyError = (key: string) =>
  `Duplicate key found in dictionary: "${key}"`;

/**
 * Flattens a nested dictionary by concatenating nested keys.
 * Throws an error if two keys result in the same flattened key.
 * @param {Record<string, any>} dictionary - The dictionary to flatten.
 * @param {string} [prefix=''] - The prefix for nested keys.
 * @returns {Record<string, React.ReactNode>} The flattened dictionary object.
 * @throws {Error} If two keys result in the same flattened key.
 */
export function flattenDictionary(
  dictionary: Dictionary,
  prefix: string = ''
): FlattenedDictionary {
  const flattened: FlattenedDictionary = {};
  for (const [key, value] of Object.entries(dictionary)) {
    const newKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      const nestedFlattened = flattenDictionary(value, newKey);
      for (const [flatKey, flatValue] of Object.entries(nestedFlattened)) {
        if (flattened.hasOwnProperty(flatKey)) {
          logErrorAndExit(createDuplicateKeyError(flatKey));
        }
        flattened[flatKey] = flatValue;
      }
    } else {
      if (flattened.hasOwnProperty(newKey)) {
        logErrorAndExit(createDuplicateKeyError(newKey));
      }
      flattened[newKey] = value;
    }
  }
  return flattened;
}
