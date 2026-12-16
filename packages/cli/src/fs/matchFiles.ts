import fs from 'node:fs';
import path from 'node:path';
import fg from 'fast-glob';
import micromatch from 'micromatch';

function sourceFileSystem(cwd: string, ignore: string[]) {
  // A trailing /**/* excludes the contents of a directory, but not a file with its name.
  const pruned = ignore
    .filter((glob) => glob.endsWith('/**/*'))
    .map((glob) => micromatch.matcher(glob.slice(0, -5)));
  const directories = new Map<string, fs.Dirent[]>();
  const aliases = new Map<string, string>();
  let root: { dir: string; target: string } | undefined;
  function readdirSync(
    dir: string,
    options: { withFileTypes: true }
  ): fs.Dirent[];
  function readdirSync(dir: string): string[];
  function readdirSync(dir: string, options?: { withFileTypes: true }) {
    if (pruned.length) {
      const relative = path.relative(cwd, dir).split(path.sep).join('/');
      if (pruned.some((matches) => matches(relative))) return [];
    }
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
  const normalize = (pattern: string) =>
    pattern.replace(/(?<=^!?|\/)\.\/(?=.)/g, '');
  const tasks = fg.generateTasks(patterns);
  const files = new Map<string, string>();
  for (const { base, positive, negative, dynamic } of tasks) {
    // A globstar cannot match the leading .. segments of a parent workspace.
    const parent = normalize(`${base}/`).match(/^(?:\.\.\/)+/)?.[0];
    const excludes = [...negative];
    if (!positive.some((p) => /(^|[/(|])\.[^./]/.test(p)))
      excludes.push('**/.*/**');
    const ignore = excludes.flatMap((pattern) => {
      const glob = normalize(pattern);
      return parent && (glob === '**' || glob.startsWith('**/'))
        ? [glob, parent + glob]
        : [glob];
    });
    // Different glob roots can select different files from the same physical directory.
    const groups = new Map<string, string[]>();
    for (const raw of positive) {
      const pattern = normalize(raw);
      const root =
        dynamic && base === '.' && positive.length > 1
          ? (fg.generateTasks(pattern)[0]?.base ?? base)
          : base;
      const group = groups.get(root);
      if (group) group.push(pattern);
      else groups.set(root, [pattern]);
    }
    for (const group of groups.values()) {
      const { readdirSync, aliases } = sourceFileSystem(cwd, ignore);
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
