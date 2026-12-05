// Functions provided to other GT libraries

import type {
  Content,
  JsxChild,
  JsxChildren,
  Variable,
} from '@generaltranslation/format';
import type { MessageTree } from '@generaltranslation/icu';
import { stableStringify as stringify } from '../utils/stableStringify';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { isVariable } from '../utils/isVariable';
import { HashMetadata } from './types';

// ----- FUNCTIONS ----- //
/**
 * Calculates a unique hash for a given string using SHA-256.
 *
 * First 16 characters of hash, hex encoded.
 *
 * @param {string} string - The string to be hashed.
 * @returns {string} The resulting hash as a hexadecimal string.
 */
export function hashString(string: string): string {
  return bytesToHex(sha256(utf8ToBytes(string))).slice(0, 16);
}

/**
 * Calculates a unique ID for the given children objects by hashing their sanitized JSON string representation.
 *
 * @param {any} childrenAsObjects - The children objects to be hashed.
 * @param {string} [context] - The context for the children.
 * @param {number} [maxChars] - The maxChars limit for the JSX children object.
 * @param {string} [dataFormat] - The data format of the sources.
 * @param {string} [fileFormat] - The file format when the source is a whole document.
 * @param {function} [hashFunction] - Custom hash function.
 * @returns {string} - The unique hash of the children.
 */
export function hashSource(
  {
    source,
    context,
    maxChars,
    requiresReview,
    dataFormat,
    fileFormat,
  }: {
    source: Content;
  } & HashMetadata,
  hashFunction: (string: string) => string = hashString
): string {
  let sanitizedSource: SanitizedChildren | Content;
  if (dataFormat === 'JSX') {
    sanitizedSource = sanitizeJsxChildren(source as JsxChildren);
  } else {
    sanitizedSource = source;
  }
  const sanitizedData: {
    source?: SanitizedChildren | Content;
  } & HashMetadata = {
    source: sanitizedSource,
    ...(context && { context }),
    ...(maxChars != null && { maxChars: Math.abs(maxChars) }),
    // Only mixed in when true: false/absent must hash identically to
    // pre-requiresReview versions so existing projects keep their hashes
    ...(requiresReview === true && { requiresReview: true }),
    ...(dataFormat && {
      dataFormat:
        dataFormat === 'MESSAGE_TREE'
          ? getMessageTreeDataFormat(source as MessageTree)
          : dataFormat,
    }),
    ...(fileFormat && { fileFormat }),
  };
  const stringifiedData = stringify(sanitizedData);
  return hashFunction(stringifiedData);
}

/**
 * The data format a message tree is stored, hashed and translated in: text
 * that ICU reads as itself, with no braces, tags or quoting apostrophes, is
 * that ICU string, so it keeps the key and translations it had as one.
 */
export function getMessageTreeDataFormat(
  tree: MessageTree
): 'ICU' | 'MESSAGE_TREE' {
  return typeof tree === 'string' && !/[{}]|<[A-Za-z/]|'['<>]/.test(tree)
    ? 'ICU'
    : 'MESSAGE_TREE';
}

type SanitizedVariable = Omit<Variable, 'i'>;

type SanitizedElement = {
  b?: {
    [k: string]: SanitizedChildren; // Branches
  };
  c?: SanitizedChildren; // Children
  t?: string; // Branch Transformation
};
type SanitizedChild =
  | boolean
  | null
  | SanitizedElement
  | SanitizedVariable
  | string;
type SanitizedChildren = SanitizedChild | SanitizedChild[];

/**
 * Sanitizes a child object by removing the data-_gt attribute and its branches.
 *
 * @param child - The child object to sanitize.
 * @returns The sanitized child object.
 *
 */
const sanitizeChild = (child: boolean | null | JsxChild): SanitizedChild => {
  if (child && typeof child === 'object') {
    const newChild: SanitizedChild = {};
    if ('c' in child && child.c) {
      newChild.c = sanitizeJsxChildren(child.c);
    }
    if ('d' in child) {
      const generaltranslation = child?.d;
      if (generaltranslation?.b) {
        // The only thing that prevents sanitizeJsx from being stable is
        // the order of the keys in the branches object.
        // We don't sort them because stable-stringify sorts them anyways
        newChild.b = Object.fromEntries(
          Object.entries(generaltranslation.b).map(([key, value]) => [
            key,
            sanitizeJsxChildren(value as JsxChildren),
          ])
        );
      }
      if (generaltranslation?.t) {
        newChild.t = generaltranslation.t;
      }
    }
    if (isVariable(child)) {
      return { ...(child.k && { k: child.k }), v: child.v };
    }
    return newChild;
  }
  return child;
};

function sanitizeJsxChildren(
  childrenAsObjects: JsxChildren
): SanitizedChildren {
  return Array.isArray(childrenAsObjects)
    ? childrenAsObjects.map(sanitizeChild)
    : sanitizeChild(childrenAsObjects);
}
