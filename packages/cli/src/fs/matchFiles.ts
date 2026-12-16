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
  const logicalPath = (dir: string) => {
    const suffix = path.relative(start, dir).split(path.sep).join('/');
    if (!suffix) return root;
    return root === '.' ? suffix : `${root}/${suffix}`;
  };
  // Shortening a glob ending in a dynamic directory can make it match the parent too.
  const pruned = ignore
    .filter((glob) => glob.endsWith('/**/*'))
    .map((glob) => glob.slice(0, -5))
    .filter((prefix) => !micromatch.scan(path.posix.basename(prefix)).isGlob)
    .map((prefix) => micromatch.matcher(prefix));
  const directories = new Map<string, fs.Dirent[]>();
  const paths = new Map<string, string>();
  const visits = new Map<
    string,
    { first: string; states?: Map<string, Set<string>> }
  >();
  let matchers: Array<(dir: string) => boolean> | undefined;
  // Only repeated targets need to distinguish paths with different remaining glob requirements.
  function state(dir: string) {
    if (!matchers) {
      const prefixes = new Map<string, boolean>();
      for (const glob of [...patterns, ...ignore]) {
        const dot = ignore.includes(glob);
        const branches: number[] = [];
        let prefix = '';
        for (let i = 0; i < glob.length; i++) {
          const char = glob.charAt(i);
          if (char === '\\') {
            prefix += glob.slice(i, i + 2);
            i++;
            continue;
          }
          if (char === '(') branches.push(prefix.length + 1);
          if (char === ')' && branches.length) {
            branches.pop();
            if (!branches.length) prefix = glob.slice(0, i);
          }
          const branch = branches.at(-1);
          if (char === '|' && branch !== undefined) {
            prefix = prefix.slice(0, branch);
            continue;
          }
          if (char === '/' && i)
            prefixes.set(prefix + ')'.repeat(branches.length), dot);
          prefix += char;
        }
        if (glob.endsWith('/**')) prefixes.set(glob, dot);
      }
      matchers = [...prefixes].map(([prefix, dot]) => {
        const matches = micromatch.matcher(prefix, { dot });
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

  function ancestors(dir: string) {
    const result = new Set<string>();
    let parent = path.dirname(dir);
    for (;;) {
      const target = paths.get(parent);
      if (!target) break;
      result.add(target);
      const next = path.dirname(parent);
      if (next === parent) break;
      parent = next;
    }
    return result;
  }

  function enter(dir: string, target: string) {
    const seen = visits.get(target);
    if (seen) {
      const blocked = ancestors(dir);
      if (blocked.has(target)) return false;
      seen.states ??= new Map([[state(seen.first), ancestors(seen.first)]]);
      const current = state(dir);
      const previous = seen.states.get(current);
      if (previous) {
        // A previously blocked ancestor may be reachable through this alias.
        const count = previous.size;
        for (const entry of previous)
          if (!blocked.has(entry)) previous.delete(entry);
        if (previous.size === count && !original(dir, target)) return false;
      } else {
        seen.states.set(current, blocked);
      }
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
      const parts = root.split('/');
      const parent = parts.slice(0, parts.lastIndexOf('..') + 1).join('/');
      const excludes = [...negative];
      if (!group.some((p) => /(^|[/(|])\.[^./]/.test(p) || p.includes('[.]')))
        excludes.push('**/.*/**');
      const ignore = excludes.flatMap((pattern) => {
        const glob = normalize(pattern);
        return parent && (glob === '**' || glob.startsWith('**/'))
          ? [glob, `${parent}/${glob}`]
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
        const prior = files.get(key);
        if (
          !prior ||
          original(dir, target) ||
          (file < prior && !original(path.dirname(prior), target))
        )
          files.set(key, file);
      }
    }
  }
  return [...files.values()];
}
