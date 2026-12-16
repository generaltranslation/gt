import fs from 'node:fs';
import path from 'node:path';
import fg from 'fast-glob';

function sourceFileSystem() {
  const directories = new Map<string, fs.Dirent[]>();
  const aliases = new Map<string, string>();
  let root: { dir: string; target: string } | undefined;
  function readdirSync(
    dir: string,
    options: { withFileTypes: true }
  ): fs.Dirent[];
  function readdirSync(dir: string): string[];
  function readdirSync(dir: string, options?: { withFileTypes: true }) {
    const target = fs.realpathSync.native(dir);
    root ??= { dir, target };
    if (dir !== target) {
      const original = path.resolve(
        root.dir,
        path.relative(root.target, target)
      );
      if (dir !== original) aliases.set(path.normalize(dir), original);
    }
    let entries = directories.get(target);
    if (!entries) {
      entries = fs.readdirSync(dir, { withFileTypes: true });
      // Let glob filters see each alias, but expand links from a physical directory only once.
      directories.set(
        target,
        entries.filter((entry) => !entry.isSymbolicLink())
      );
    }
    return options ? entries : entries.map((entry) => entry.name);
  }
  return { readdirSync, aliases };
}

export function matchFiles(cwd: string, patterns: string[]): string[] {
  const tasks = fg.generateTasks(
    patterns.map((pattern) => pattern.replace(/(?<=^!?|\/)\.\/(?=.)/g, ''))
  );
  const files = new Map<string, string>();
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
      const { readdirSync, aliases } = sourceFileSystem();
      const matches = fg.sync(group, {
        cwd,
        absolute: true,
        onlyFiles: true,
        ignore,
        fs: { readdirSync },
      });
      for (const file of matches) {
        const normalized = path.normalize(file);
        const target = aliases.get(path.dirname(normalized));
        const key = target
          ? path.join(target, path.basename(file))
          : normalized;
        if (!target || !files.has(key)) files.set(key, file);
      }
    }
  }
  return [...files.values()];
}
