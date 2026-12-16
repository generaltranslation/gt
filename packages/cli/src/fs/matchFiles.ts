import fs from 'node:fs';
import path from 'node:path';
import fg from 'fast-glob';
import micromatch from 'micromatch';

function sourceFileSystem(
  cwd: string,
  root: string,
  patterns: string[],
  ignore: string[]
) {
  // Resolving from cwd would shorten a logical root like ../../packages to .. inside packages/web.
  const start = path.resolve(cwd, root);
  const logicalPath = (dir: string) =>
    path.posix.join(root, path.relative(start, dir).split(path.sep).join('/'));
  // Shortening a glob ending in a dynamic directory can make it match the parent too.
  const pruned = ignore
    .filter((glob) => glob.endsWith('/**/*'))
    .map((glob) => glob.slice(0, -5))
    .filter((prefix) => !micromatch.scan(path.posix.basename(prefix)).isGlob)
    .map((prefix) => micromatch.matcher(prefix));
  const directories = new Map<string, fs.Dirent[]>();
  const paths = new Map<string, string>();
  const visits = new Map<string, { first: string; states?: Set<string> }>();
  let matchers: Array<(dir: string) => boolean> | undefined;
  // Only repeated targets need to distinguish paths with different remaining glob requirements.
  function state(dir: string) {
    if (!matchers) {
      const prefixes = new Set<string>();
      for (const glob of [...patterns, ...ignore]) {
        let depth = 0;
        for (let i = 0; i < glob.length; i++) {
          if (glob[i] === '\\') i++;
          else if (glob[i] === '(') depth++;
          else if (glob[i] === ')' && depth) depth--;
          else if (glob[i] === '/' && i) {
            // A slash can fall inside an extglob such as @(web/landing|admin/settings).
            prefixes.add(glob.slice(0, i) + ')'.repeat(depth));
          }
        }
        if (glob.endsWith('/**')) prefixes.add(glob);
      }
      matchers = [...prefixes].map((prefix) => {
        const matches = micromatch.matcher(prefix);
        return path.isAbsolute(prefix)
          ? (dir: string) => matches(dir.split(path.sep).join('/'))
          : (dir: string) => matches(logicalPath(dir));
      });
    }
    return matchers.map((matches) => Number(matches(dir))).join('');
  }

  let physicalCwd: string | undefined;
  function original(dir: string, target: string) {
    if (dir === target) return true;
    physicalCwd ??= fs.realpathSync.native(cwd);
    return path.relative(cwd, dir) === path.relative(physicalCwd, target);
  }

  function enter(dir: string, target: string) {
    const seen = visits.get(target);
    if (seen) {
      let parent = path.dirname(dir);
      while (paths.has(parent)) {
        if (paths.get(parent) === target) return false;
        const next = path.dirname(parent);
        if (next === parent) break;
        parent = next;
      }
      seen.states ??= new Set([state(seen.first)]);
      const current = state(dir);
      if (seen.states.has(current) && !original(dir, target)) return false;
      seen.states.add(current);
    } else {
      visits.set(target, { first: dir });
    }
    paths.set(path.normalize(dir), target);
    return true;
  }
  function readdirSync(
    dir: string,
    options: { withFileTypes: true }
  ): fs.Dirent[];
  function readdirSync(dir: string): string[];
  function readdirSync(dir: string, options?: { withFileTypes: true }) {
    if (pruned.length) {
      const relative = logicalPath(dir);
      if (pruned.some((matches) => matches(relative))) return [];
    }
    const target = fs.realpathSync.native(dir);
    if (!enter(dir, target)) return [];
    let entries = directories.get(target);
    if (!entries) {
      entries = fs.readdirSync(dir, { withFileTypes: true });
      directories.set(target, entries);
    }
    return options ? entries : entries.map((entry) => entry.name);
  }
  return { readdirSync, paths, original };
}

export function matchFiles(cwd: string, patterns: string[]): string[] {
  const normalize = (pattern: string) =>
    pattern.replace(/(?<=^!?|\/)\.\/(?=.)/g, '');
  const tasks = fg.generateTasks(patterns);
  const files = new Map<string, string>();
  for (const { base, positive, negative, dynamic } of tasks) {
    // Different glob roots can select different files from the same physical directory.
    const groups = new Map<string, string[]>();
    for (const raw of positive) {
      const pattern = normalize(raw);
      const root = !dynamic
        ? path.posix.dirname(pattern)
        : base === '.' && positive.length > 1
          ? (fg.generateTasks(pattern)[0]?.base ?? base)
          : normalize(base);
      const group = groups.get(root);
      if (group) group.push(pattern);
      else groups.set(root, [pattern]);
    }
    for (const [root, group] of groups) {
      // A globstar cannot match the leading .. segments of a parent workspace.
      const parent = normalize(`${root}/`).match(/^(?:\.\.\/)+/)?.[0];
      const excludes = [...negative];
      if (!group.some((p) => /(^|[/(|])\.[^./]/.test(p)))
        excludes.push('**/.*/**');
      const ignore = excludes.flatMap((pattern) => {
        const glob = normalize(pattern);
        return parent && (glob === '**' || glob.startsWith('**/'))
          ? [glob, parent + glob]
          : [glob];
      });

      const { readdirSync, paths, original } = sourceFileSystem(
        cwd,
        root,
        group,
        ignore
      );
      const matches = fg.sync(group, {
        cwd,
        absolute: true,
        onlyFiles: true,
        ignore,
        fs: { readdirSync },
      });
      for (const file of matches) {
        const normalized = path.normalize(file);
        const dir = path.dirname(normalized);
        let target = paths.get(dir);
        // Explicit files bypass fast-glob's directory walk.
        if (!target) {
          target = fs.realpathSync.native(dir);
          paths.set(dir, target);
        }
        const key = path.join(target, path.basename(file));
        if (!files.has(key) || original(dir, target)) files.set(key, file);
      }
    }
  }
  return [...files.values()];
}
