import fs from 'node:fs';
import path from 'node:path';
import fg from 'fast-glob';
import { createDiagnosticMessage } from 'generaltranslation/diagnostics';

function fail(whatHappened: string, details: string): never {
  throw new Error(createDiagnosticMessage({ whatHappened, details }));
}

function workspaceRoot(project: string) {
  for (let dir = project; path.dirname(dir) !== dir; dir = path.dirname(dir)) {
    if (
      fs.existsSync(path.join(dir, 'pnpm-workspace.yaml')) ||
      fs.existsSync(path.join(dir, '.git'))
    )
      return dir;
    const pkg = path.join(dir, 'package.json');
    if (
      fs.existsSync(pkg) &&
      JSON.parse(fs.readFileSync(pkg, 'utf8')).workspaces
    )
      return dir;
  }
  return project;
}

function relative(root: string, file: string) {
  return path.relative(root, file).split(path.sep).join('/');
}

function outside(file: string) {
  return file === '..' || file.startsWith('../') || path.isAbsolute(file);
}

const posixClass =
  /\[\[:(?:alnum|alpha|ascii|blank|cntrl|digit|graph|lower|print|punct|space|upper|word|xdigit):\]\]/g;

export function sourcePath(root: string, file: string, pattern = false) {
  const name = relative(root, file);
  const checked = pattern ? name.replace(posixClass, '') : name;
  if (outside(name) || /[\\:\0]/.test(checked))
    fail('Expected a source inside the project or its workspace', name);
  return name;
}

// fast-glob can start its walk inside a symlink even with followSymbolicLinks disabled.
function checkBase(root: string, base: string) {
  if (path.isAbsolute(base) || base.split('/').includes('..'))
    fail('Expected a workspace-relative source pattern', base);
  let dir = root;
  for (const part of base.split('/')) {
    dir = path.join(dir, part);
    const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
    if (!stat) break;
    if (stat.isSymbolicLink())
      fail('Unsupported symbolic link in source path', base);
  }
}

export function findSources(
  project: string,
  inputs: string[],
  explicit: boolean
) {
  const base = explicit ? process.cwd() : project;
  const paths = inputs.map((input) => {
    const negative = input.startsWith('!') && !input.startsWith('!(');
    const pattern = (negative ? input.slice(1) : input).replaceAll('\\', '/');
    if (!pattern || (path.sep !== '\\' && /^[A-Za-z]:/.test(pattern)))
      fail('Invalid source pattern', input);
    return { negative, absolute: path.resolve(base, pattern) };
  });
  const root = paths.some(({ absolute }) =>
    outside(relative(project, absolute))
  )
    ? workspaceRoot(project)
    : project;
  const include: string[] = [];
  const exclude = ['**/.next/**', '**/*.d.{ts,mts,cts}'];
  for (const { negative, absolute } of paths) {
    const name = sourcePath(root, absolute, true);
    checkBase(root, name);
    const stat = fs.statSync(absolute, { throwIfNoEntry: false });
    // A second escape on + or @ before an escaped parenthesis breaks fast-glob’s walk base.
    const literal =
      name && fg.posix.escapePath(name).replace(/\\([+@])(?=\\\()/g, '$1');
    const directory =
      stat?.isDirectory() ||
      (!stat && !fg.isDynamicPattern(name) && !path.extname(name));
    const pattern = directory
      ? (literal ? literal + '/' : '') + '**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts}'
      : stat?.isFile()
        ? literal
        : name;
    (negative ? exclude : include).push(pattern);
  }
  const skipDependencies = ['**/node_modules/**', ...exclude];
  const installed = (pattern: string) =>
    pattern.split('/').includes('node_modules');
  const sources = new Set<string>();
  for (const pattern of include) {
    for (const task of fg.generateTasks(pattern)) {
      checkBase(root, task.base);
      if (!task.dynamic)
        for (const file of task.positive) checkBase(root, file);
    }
    const matches = fg
      .sync(pattern, {
        cwd: root,
        followSymbolicLinks: false,
        // The CLI can explicitly inspect an installed library outside the Next loader's scope.
        ignore: installed(pattern) ? exclude : skipDependencies,
      })
      .filter((file) => /\.(?:[cm]?[jt]s|[jt]sx)$/.test(file));
    if (explicit && !matches.length)
      fail(
        'A source pattern matched no JavaScript or TypeScript files',
        pattern
      );
    for (const file of matches) sources.add(path.join(root, file));
  }
  if (!sources.size)
    fail('No JavaScript or TypeScript source files matched', inputs.join(', '));
  const packages = include.filter(installed);
  const mixed = packages.length > 0 && packages.length < include.length;
  return {
    root,
    scope: {
      project: relative(root, project) || '.',
      include: mixed
        ? include.filter((pattern) => !installed(pattern))
        : include,
      exclude: packages.length === include.length ? exclude : skipDependencies,
      // A global node_modules exclusion would also prune the explicitly requested package.
      ...(mixed && { installed: { include: packages, exclude } }),
    },
    sources: [...sources].sort(),
  };
}
