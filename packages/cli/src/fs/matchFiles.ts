import fs from 'node:fs';
import path from 'node:path';
import fg from 'fast-glob';

// Directory discovery matches node_modules as a leaf, while broad source scans skip it entirely.
function sourceFileSystem(listDependencyRoots: boolean) {
  function readdirSync(
    dir: string,
    options: { withFileTypes: true }
  ): fs.Dirent[];
  function readdirSync(dir: string): string[];
  function readdirSync(dir: string, options?: { withFileTypes: true }) {
    if (listDependencyRoots && path.basename(dir) === 'node_modules') return [];
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const visible = listDependencyRoots
      ? entries
      : entries.filter(
          (entry) => entry.name !== 'node_modules' || entry.isFile()
        );
    return options ? visible : visible.map((entry) => entry.name);
  }
  return { readdirSync };
}

export function matchFiles(cwd: string, patterns: string[]): string[] {
  const sources: string[] = [];
  const dependencies: string[] = [];
  const tasks = fg.generateTasks(patterns);
  const excludes = [...(tasks[0]?.negative ?? [])];
  const parents = new Set<string>();
  for (const pattern of tasks.flatMap((task) => task.positive)) {
    const parent = pattern.match(/^(?:\.\/)?((?:\.\.\/)+)/)?.[1];
    if (parent) parents.add(parent);
    const parts = pattern.split('/');
    if (parts.includes('node_modules')) {
      dependencies.push(pattern);
      continue;
    }
    sources.push(pattern);
    // Only the literal arm of @(src|node_modules) should bypass dependency pruning.
    for (const [index, part] of parts.entries()) {
      if (
        /^@\([^()\\]+\)$/.test(part) &&
        part
          .slice(2, -1)
          .replace(/\[[^\]]*\]/g, '*')
          .split('|')
          .includes('node_modules')
      ) {
        const explicit = [...parts];
        explicit[index] = 'node_modules';
        dependencies.push(explicit.join('/'));
      }
    }
  }

  // A globstar never matches a ".." segment, even in a negative pattern.
  const recursive = excludes.filter((p) => p === '**' || p.startsWith('**/'));
  for (const parent of parents) {
    for (const pattern of recursive) excludes.push(parent + pattern);
  }
  const options = { cwd, absolute: true, onlyFiles: true, ignore: excludes };
  const files = fg.sync(sources, { ...options, fs: sourceFileSystem(false) });
  if (!dependencies.length) return files;

  // For directory discovery, dir/**/* excludes every descendant just like dir/**.
  const subtreeExcludes = excludes
    .map((pattern) =>
      pattern.endsWith('/**/*') ? pattern.slice(0, -2) : pattern
    )
    .filter(
      (pattern) =>
        pattern.endsWith('/**') || !fg.isDynamicPattern(path.basename(pattern))
    );

  // A globstar before node_modules must not follow dependency links to find its own matches.
  const explicit = dependencies.flatMap((pattern) => {
    const parts = pattern.split('/');
    const index = parts.indexOf('node_modules');
    const prefix = parts.slice(0, index + 1);
    if (!prefix.includes('**')) return pattern;
    const suffix = parts.slice(index + 1).join('/');
    return fg
      .sync(prefix.join('/'), {
        cwd,
        fs: sourceFileSystem(true),
        ignore: subtreeExcludes,
        onlyDirectories: true,
      })
      .map((dir) => `${fg.convertPathToPattern(dir)}/${suffix}`);
  });
  return files.concat(fg.sync(explicit, options));
}
