import fg from 'fast-glob';

const GLOB_OPTIONS = {
  absolute: true,
  onlyFiles: true,
} as const;

// A leading `!` starts an exclusion, except in `!(...)`, which is an extglob.
function isExclusion(pattern: string): boolean {
  return pattern.startsWith('!') && pattern[1] !== '(';
}

// Parentheses group alternatives in a glob, so a folder such as `(marketing)` is
// read as the text `marketing` and the pattern finds nothing.
function escapeParentheses(pattern: string): string {
  return pattern.replace(/[()]/g, '\\$&');
}

export function matchFiles(cwd: string, patterns: string[]): string[] {
  const exclusions = patterns.filter(isExclusion);
  const inclusions = patterns.filter((pattern) => !isExclusion(pattern));
  if (inclusions.length === 0) {
    return fg.sync(patterns, { cwd, ...GLOB_OPTIONS });
  }
  const matches = new Set<string>();
  for (const pattern of inclusions) {
    // An exclusion only removes matches from the call it is passed to.
    const call = [pattern, ...exclusions];
    let found = fg.sync(call, { cwd, ...GLOB_OPTIONS });
    if (found.length === 0) {
      // Escaping only the positive pattern would leave an exclusion naming the
      // same folder with its parentheses still read as glob syntax.
      const escapedCall = call.map(escapeParentheses);
      if (escapedCall.some((escaped, index) => escaped !== call[index])) {
        found = fg.sync(escapedCall, { cwd, ...GLOB_OPTIONS });
      }
    }
    for (const file of found) {
      matches.add(file);
    }
  }
  return [...matches];
}
