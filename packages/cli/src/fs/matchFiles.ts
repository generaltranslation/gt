import fs from 'node:fs';
import path from 'node:path';
import fg from 'fast-glob';

// Prune dependency directories before fast-glob follows their workspace links.
function readSourceDirectory(
  dir: string,
  options: { withFileTypes: true }
): fs.Dirent[];
function readSourceDirectory(dir: string): string[];
function readSourceDirectory(dir: string, options?: { withFileTypes: true }) {
  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.name !== 'node_modules' || entry.isFile());
  return options ? entries : entries.map((entry) => entry.name);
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
  const sourceFs = { readdirSync: readSourceDirectory };
  const files = fg.sync(sources, { ...options, fs: sourceFs });
  if (!dependencies.length) return files;

  // A globstar before node_modules must not follow dependency links to find its own matches.
  const explicit = dependencies.flatMap((pattern) => {
    const parts = pattern.split('/');
    const index = parts.indexOf('node_modules');
    const prefix = parts.slice(0, index);
    if (!prefix.includes('**')) return pattern;
    const roots = [prefix.join('/')];
    if (prefix.at(-1) === '**')
      roots.push(prefix.slice(0, -1).join('/') || '.');
    const suffix = parts.slice(index).join('/');
    return fg
      .sync(roots, {
        cwd,
        fs: sourceFs,
        ignore: excludes,
        onlyDirectories: true,
      })
      .filter((dir) => fs.existsSync(path.resolve(cwd, dir, 'node_modules')))
      .map((dir) => `${fg.convertPathToPattern(dir)}/${suffix}`);
  });
  return files.concat(fg.sync(explicit, options));
}
