import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import fg from 'fast-glob';
import micromatch from 'micromatch';
// oxlint-disable-next-line no-restricted-imports -- only the build config and its loader read the manifest
import * as v from 'valibot';
import { createGtNextPluginDiagnostic } from '../../errors/diagnostics';

const pattern = v.pipe(v.string(), v.nonEmpty());
export const scopeSchema = v.object({
  project: pattern,
  include: v.pipe(v.array(pattern), v.nonEmpty()),
  exclude: v.array(pattern),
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
  // Literal route names may escape glob metacharacters.
  checkPath(value.replace(/\\([!*?+@()[\]{}|])/g, '$1'));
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
  const { include, exclude } = scope;
  for (const value of [...include, ...exclude]) checkPattern(value);
  // Compile the loader's predicates from fast-glob's own brace expansions.
  const tasks = fg.generateTasks(include, { ignore: exclude });
  const positive = tasks.flatMap((task) => task.positive);
  const negative = tasks[0]?.negative ?? [];
  for (const value of [...positive, ...negative]) checkPattern(value);
  const included = positive.map((value) =>
    micromatch.makeRe(value, { posix: true })
  );
  const excluded = negative.map((value) =>
    micromatch.makeRe(value, { posix: true, dot: true })
  );
  function classify(path: string) {
    if (!isSource(path) || !included.some((re) => re.test(path)))
      return 'outside';
    return excluded.some((re) => re.test(path)) ? 'excluded' : 'included';
  }
  function checkCoverage(files: ReadonlyMap<string, unknown>) {
    for (const task of tasks) {
      checkBase(root, task.base);
      if (!task.dynamic)
        for (const file of task.positive) checkBase(root, file);
    }
    const matches = fg.sync(include, {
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
  return { root, classify, checkCoverage };
}
