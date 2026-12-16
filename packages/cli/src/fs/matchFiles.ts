import fg from 'fast-glob';

const GLOB_OPTIONS = {
  absolute: true,
  onlyFiles: true,
} as const;

// Parentheses group alternatives in a glob, so a route-group folder such as
// `(marketing)` is matched as the text `marketing` and the pattern finds
// nothing. Escape them only when the pattern as written finds nothing, so a
// pattern that uses parens on purpose keeps its meaning.
function escapeParentheses(pattern: string): string {
  return pattern.replace(/[()]/g, '\\$&');
}

export function matchFiles(cwd: string, patterns: string[]): string[] {
  const negatives = patterns.filter((pattern) => pattern.startsWith('!'));
  const positives = patterns.filter((pattern) => !pattern.startsWith('!'));
  const matches = new Set<string>();
  for (const pattern of positives) {
    // The negative patterns go with every positive one: fast-glob only removes
    // a match from the positives of the same call.
    let found = fg.sync([pattern, ...negatives], { cwd, ...GLOB_OPTIONS });
    if (found.length === 0) {
      const escapedPattern = escapeParentheses(pattern);
      if (escapedPattern !== pattern) {
        found = fg.sync([escapedPattern, ...negatives], {
          cwd,
          ...GLOB_OPTIONS,
        });
      }
    }
    for (const file of found) {
      matches.add(file);
    }
  }
  return [...matches];
}
