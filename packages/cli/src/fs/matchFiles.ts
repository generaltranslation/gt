import fs from 'node:fs';
import path from 'node:path';
import fg from 'fast-glob';

function sourceFileSystem() {
  const visited = new Set<string>();
  let root: { dir: string; target: string } | undefined;
  function readdirSync(
    dir: string,
    options: { withFileTypes: true }
  ): fs.Dirent[];
  function readdirSync(dir: string): string[];
  function readdirSync(dir: string, options?: { withFileTypes: true }) {
    const target = fs.realpathSync.native(dir);
    root ??= { dir, target };
    // An alias must not claim a directory before its own path gets matched.
    if (
      target.startsWith(root.target + path.sep) &&
      path.relative(root.dir, dir) !== path.relative(root.target, target)
    )
      return [];
    if (visited.has(target)) return [];
    visited.add(target);
    return options ? fs.readdirSync(dir, options) : fs.readdirSync(dir);
  }
  return { readdirSync };
}

export function matchFiles(cwd: string, patterns: string[]): string[] {
  const tasks = fg.generateTasks(
    patterns.map((pattern) => pattern.replace(/(^!?|\/)(?:\.\/)+(?=.)/g, '$1'))
  );
  const files = new Set<string>();
  for (const { base, positive, negative } of tasks) {
    // A globstar cannot match the leading .. segments of a parent workspace.
    const parent = `${base}/`.match(/^(?:\.\.\/)+/)?.[0];
    const excludes = [...negative];
    if (!positive.some((p) => /(^|\/)\.[^./]/.test(p)))
      excludes.push('**/.*/**');
    const ignore = excludes.flatMap((pattern) => {
      const glob = pattern.replace(/\/\*\*\/\*$/, '/**');
      return parent && (glob === '**' || glob.startsWith('**/'))
        ? [glob, parent + glob]
        : [glob];
    });
    // Different glob roots can select different files from the same physical directory.
    const groups = base === '.' ? positive.map((p) => [p]) : [positive];
    for (const group of groups) {
      const matches = fg.sync(group, {
        cwd,
        absolute: true,
        onlyFiles: true,
        ignore,
        fs: sourceFileSystem(),
      });
      for (const file of matches) files.add(file);
    }
  }
  return [...files];
}
