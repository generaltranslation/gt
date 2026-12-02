const SLASH = 47;
const BACKSLASH = 92;

type CharTest = (code: number) => boolean;

const isSlash: CharTest = (code) => code === SLASH;
const isSeparator: CharTest = (code) => code === SLASH || code === BACKSLASH;

export function trimStart(value: string, shouldTrim: CharTest): string {
  let start = 0;
  while (start < value.length && shouldTrim(value.charCodeAt(start))) start++;
  return start === 0 ? value : value.slice(start);
}

export function trimEnd(value: string, shouldTrim: CharTest): string {
  let end = value.length;
  while (end > 0 && shouldTrim(value.charCodeAt(end - 1))) end--;
  return end === value.length ? value : value.slice(0, end);
}

export function stripLeadingSlashes(value: string): string {
  return trimStart(value, isSlash);
}

export function stripTrailingSlashes(value: string): string {
  return trimEnd(value, isSlash);
}

export function stripSlashes(value: string): string {
  return stripLeadingSlashes(stripTrailingSlashes(value));
}

export function stripLeadingSeparators(value: string): string {
  return trimStart(value, isSeparator);
}

/** Replaces each run of `/` and `\` with a single `/`. */
export function collapseSeparators(value: string): string {
  let output = '';
  let previousWasSeparator = false;
  for (let index = 0; index < value.length; index++) {
    const separator = isSeparator(value.charCodeAt(index));
    if (!separator) output += value[index];
    else if (!previousWasSeparator) output += '/';
    previousWasSeparator = separator;
  }
  return output;
}

/** Matches the characters that `\s` matches in a regular expression. */
export function isWhitespace(code: number): boolean {
  return (
    (code >= 0x09 && code <= 0x0d) ||
    code === 0x20 ||
    code === 0xa0 ||
    code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000 ||
    code === 0xfeff
  );
}
