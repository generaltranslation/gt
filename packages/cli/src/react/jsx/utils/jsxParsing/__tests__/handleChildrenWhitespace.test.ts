import { describe, it, expect } from 'vitest';
import { trimJsxStringChild } from '../handleChildrenWhitespace.js';

describe('trimJsxStringChild', () => {
  it.each<[string, string, string]>([
    ['keeps single-line text as is', 'Alpha  one', 'Alpha  one'],
    [
      'keeps a run of spaces inside a line',
      'Bravo  two\n      more',
      'Bravo  two more',
    ],
    [
      'joins lines with one space',
      'Charlie three\n      more',
      'Charlie three more',
    ],
    [
      'keeps a longer run of spaces',
      'Golf.   Seven\n      more',
      'Golf.   Seven more',
    ],
    [
      'trims whitespace around line breaks',
      '\n    Hello   \n    world  \n  ',
      'Hello world',
    ],
    ['drops whitespace-only lines', 'Hello\n   \n\t\n world', 'Hello world'],
    [
      'normalizes CRLF line endings',
      'Hello  there\r\n  world',
      'Hello  there world',
    ],
    ['keeps a non-breaking space', 'Hello \n  world', 'Hello  world'],
    ['returns an empty string for whitespace only', '\n   \n  ', ''],
  ])('%s', (_name, input, expected) => {
    expect(trimJsxStringChild(input)).toBe(expected);
  });
});
