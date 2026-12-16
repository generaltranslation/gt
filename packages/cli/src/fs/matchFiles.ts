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
  return pattern.replace(/(?<!\\)([()])/g, '\\$1');
}

// An exclusion that names a route group excludes nothing, because its
// parentheses are read as glob syntax, so it runs in both readings. Only
// narrows the result, and a pattern that already escapes its parentheses is
// passed through unchanged.
function withLiteralVariant(patterns: string[]): string[] {
  const variants = patterns.flatMap((pattern) => {
    const escaped = escapeParentheses(pattern);
    return escaped === pattern ? [pattern] : [pattern, escaped];
  });
  return [...new Set(variants)];
}

export function matchFiles(cwd: string, patterns: string[]): string[] {
  const inclusions = patterns.filter((pattern) => !isExclusion(pattern));
  if (inclusions.length === 0) {
    return fg.sync(patterns, { cwd, ...GLOB_OPTIONS });
  }
  const exclusions = withLiteralVariant(patterns.filter(isExclusion));
  const matches = new Set<string>();
  for (const pattern of inclusions) {
    let found = fg.sync([pattern, ...exclusions], { cwd, ...GLOB_OPTIONS });
    if (found.length === 0 && !pattern.startsWith('!(')) {
      const escaped = escapeParentheses(pattern);
      if (escaped !== pattern) {
        found = fg.sync([escaped, ...exclusions], { cwd, ...GLOB_OPTIONS });
      }
    }
    for (const file of found) {
      matches.add(file);
    }
  }
  return [...matches];
}
