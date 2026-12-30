import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, posix, relative, sep } from 'node:path';
import fg from 'fast-glob';
import micromatch from 'micromatch';
// oxlint-disable-next-line no-restricted-imports -- only the build config and its loader read the manifest
import * as v from 'valibot';
import { createGtNextPluginDiagnostic } from '../../errors/diagnostics';

export const nonEmptyPath = v.pipe(v.string(), v.nonEmpty());
export const scopeSchema = v.object({
  project: nonEmptyPath,
  include: v.pipe(v.array(nonEmptyPath), v.nonEmpty()),
  exclude: v.array(nonEmptyPath),
});

export function fail(whatHappened: string, details: string): never {
  throw new Error(
    createGtNextPluginDiagnostic({
      severity: 'Error',
      whatHappened,
      details,
      fix: 'Regenerate a complete extraction manifest from the original sources and run a clean build',
    })
  );
}

export function projectPath(root: string, file: string) {
  return relative(root, file).split(sep).join('/');
}

export function checkPath(path: string) {
  if (
    !path ||
    /[\\:\0]/.test(path) ||
    path.startsWith('/') ||
    path.split('/').some((part) => !part || part === '.' || part === '..')
  )
    fail('Expected a project-relative source path', path);
}

// An absolute path lets next build <app-dir> load the config from a parent directory.
export function appDirectory(manifestPath: string) {
  const cwd = realpathSync(process.cwd());
  if (!isAbsolute(manifestPath)) return cwd;
  const markers = [
    'package.json',
    'next.config.js',
    'next.config.mjs',
    'next.config.ts',
    'next.config.mts',
  ];
  for (
    let dir = dirname(manifestPath);
    dirname(dir) !== dir;
    dir = dirname(dir)
  ) {
    if (dir === cwd || markers.some((name) => existsSync(join(dir, name))))
      return realpathSync(dir);
  }
  fail(
    'Could not locate the Next.js application for the manifest',
    manifestPath
  );
}

function workspaceRoot(app: string, project: string) {
  if (project === '.') return app;
  checkPath(project);
  for (let dir = app; dirname(dir) !== dir; dir = dirname(dir)) {
    const pkg = join(dir, 'package.json');
    if (
      existsSync(join(dir, 'pnpm-workspace.yaml')) ||
      existsSync(join(dir, '.git')) ||
      (existsSync(pkg) && JSON.parse(readFileSync(pkg, 'utf8')).workspaces)
    ) {
      if (projectPath(dir, app) === project) return dir;
      break;
    }
  }
  fail('Extraction project does not match the current workspace', project);
}

export function isSource(path: string) {
  return (
    /\.(?:[cm]?[jt]s|[jt]sx)$/.test(path) &&
    !/\.d\.[cm]?ts$/.test(path) &&
    !path
      .split('/')
      .some(
        (part) => part === 'node_modules' || part === '.next' || part === '..'
      )
  );
}

function checkPattern(value: string) {
  // Ignore POSIX class delimiters and escaped glob metacharacters only for path validation.
  checkPath(
    value.replace(/\\([!*?+@()[\]{}|])/g, '$1').replace(/\[:[a-z]+:\]/g, 'x')
  );
  if (value.startsWith('!') && !value.startsWith('!('))
    fail(
      'Put negative source patterns in scope.exclude without the leading !',
      value
    );
}

// fast-glob starts inside a literal prefix even when followSymbolicLinks is false.
function checkBase(root: string, base: string) {
  if (base === '.') return;
  checkPath(base);
  let dir = root;
  for (const part of base.split('/')) {
    dir = join(dir, part);
    const stat = lstatSync(dir, { throwIfNoEntry: false });
    if (!stat) break;
    if (stat.isSymbolicLink())
      fail('Unsupported symbolic link in translation sources', base);
  }
}

export function resolveScope(
  app: string,
  scope: v.InferOutput<typeof scopeSchema>
) {
  const root = workspaceRoot(app, scope.project);
  // An escaped parenthesis already disables extglobs, and fast-glob retains an extra escape on + or @ in the walk base.
  const literalBase = (glob: string) => glob.replace(/\\([+@])(?=\\\()/g, '$1');
  const include = scope.include.map(literalBase);
  const exclude = scope.exclude.map(literalBase);
  for (const value of [...include, ...exclude]) checkPattern(value);
  // Compile the loader's predicates from fast-glob's own brace expansions.
  const tasks = include.flatMap((pattern) =>
    fg.generateTasks(pattern, { ignore: exclude })
  );
  const negative = tasks[0]?.negative ?? [];
  const included = tasks.flatMap(({ base, dynamic, positive }) =>
    positive.map((value) => {
      checkPattern(value);
      return { base, dynamic, re: micromatch.makeRe(value, { posix: true }) };
    })
  );
  const excluded = negative.map((value) => {
    checkPattern(value);
    return micromatch.makeRe(value, { posix: true, dot: true });
  });
  // fast-glob prunes a directory with a literal basename only below the start of each walk.
  const directories = negative
    .filter((value) => !fg.isDynamicPattern(posix.basename(value)))
    .map((value) => micromatch.makeRe(value, { posix: true }));
  function pruned(path: string, base: string) {
    if (!directories.length) return false;
    for (
      let dir = posix.dirname(path);
      dir !== '.' && dir !== base;
      dir = posix.dirname(dir)
    )
      if (directories.some((re) => re.test(dir))) return true;
    return false;
  }
  function classify(path: string) {
    if (!isSource(path)) return 'outside';
    let matched = false;
    for (const { base, dynamic, re } of included) {
      if (!re.test(path)) continue;
      if (excluded.some((exclusion) => exclusion.test(path))) return 'excluded';
      // Literal tasks read each file directly, even when a brace list has a common base.
      if (!dynamic || !pruned(path, base)) return 'included';
      matched = true;
    }
    return matched ? 'excluded' : 'outside';
  }
  function checkCoverage(files: ReadonlyMap<string, unknown>) {
    for (const task of tasks) {
      checkBase(root, task.base);
      if (!task.dynamic)
        for (const file of task.positive) checkBase(root, file);
    }
    for (const pattern of include) {
      const matches = fg.sync(pattern, {
        cwd: root,
        ignore: exclude,
        followSymbolicLinks: false,
        objectMode: true,
        onlyFiles: false,
      });
      for (const { path: file, dirent } of matches) {
        if (dirent.isSymbolicLink())
          fail('Unsupported symbolic link in translation sources', file);
        if (dirent.isFile() && isSource(file) && !files.has(file))
          fail('Missing extraction manifest entry', file);
      }
    }
  }
  return { root, classify, checkCoverage };
}
