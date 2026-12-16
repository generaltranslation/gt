import { Command } from 'commander';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextCLI } from '../../cli/next.js';
import { logger } from '../../console/logger.js';
import { matchFiles } from '../matchFiles.js';

// fast-glob captures readdirSync when it loads, before the individual tests run.
const reads = await vi.hoisted(async () => {
  const { default: fs } = await import('node:fs');
  return vi.spyOn(fs, 'readdirSync');
});
afterAll(() => vi.restoreAllMocks());

const initialCwd = process.cwd();
let root: string;
let cwd: string;

function write(file: string, content: string) {
  const target = path.join(root, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
  return target;
}

beforeEach(() => {
  vi.clearAllMocks();
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gt-globs-')));
  cwd = path.join(root, 'projects/web');
  fs.mkdirSync(cwd, { recursive: true });
});

afterEach(() => {
  process.chdir(initialCwd);
  fs.rmSync(root, { recursive: true, force: true });
});

it.each(['generate', 'validate'])(
  'gt %s scans sibling and shared sources without following their dependencies',
  async (command) => {
    const message = (text: string) =>
      "import { msg } from 'gt-next'; export const label = msg`" + text + '`;';
    write('projects/web/package.json', '{"dependencies":{"gt-next":"12.0.0"}}');
    write('projects/web/src/page.ts', message('Web'));
    write('projects/admin/page.ts', message('Admin'));
    write('packages/ui/src/button.ts', message('Button'));
    write('packages/ui/test/button.ts', message('Test'));
    write('projects/admin/private/page.ts', message('Private'));
    write('packages/ui/node_modules/lib/index.ts', message('Dependency'));
    write('projects/admin/node_modules/lib/index.ts', message('Dependency'));
    for (const alias of ['a', 'b']) {
      fs.symlinkSync(
        path.join(root, 'packages/ui'),
        path.join(root, 'projects/admin/node_modules', alias),
        'junction'
      );
    }
    write(
      'projects/web/gt.config.json',
      JSON.stringify({
        defaultLocale: 'en',
        locales: ['fr'],
        files: { gt: { output: 'locales/[locale].json' } },
        src: [
          'src/**',
          '../admin/**',
          '../../packages/**',
          '!../admin/private/**',
          '!**/test/**',
          '!**/node_modules/**',
        ],
      })
    );
    process.chdir(cwd);
    const success = vi.spyOn(logger, 'success');
    const program = new Command();
    new NextCLI(program, 'gt-next').init();
    await program.parseAsync([command], { from: 'user' });

    const directories = reads.mock.calls.map(([dir]) =>
      path.relative(root, String(dir))
    );
    expect(directories).toContain(path.join('packages', 'ui'));
    expect(
      directories.filter((dir) => dir.split(path.sep).includes('node_modules'))
    ).toEqual([]);
    if (command === 'generate') {
      const catalog = JSON.parse(fs.readFileSync('locales/en.json', 'utf8'));
      expect(new Set(Object.values(catalog))).toEqual(
        new Set(['Admin', 'Button', 'Web'])
      );
    } else {
      expect(success).toHaveBeenCalledWith(
        expect.stringContaining('Found 3 translatable entries')
      );
    }
  }
);

it('bounds cycles and repeated aliases outside dependency directories', () => {
  const first = write('packages/ui/Page.jsx', '');
  const external = path.join(root, 'external');
  write('external/README.md', '');
  for (const alias of ['left', 'right']) {
    fs.symlinkSync(external, path.join(root, 'packages/ui', alias), 'junction');
  }
  fs.symlinkSync(external, path.join(external, 'back'), 'junction');

  const files = matchFiles(cwd, ['../../packages/**']);
  expect(
    files
      .map((file) => fs.realpathSync(file))
      .sort((a, b) => a.localeCompare(b))
  ).toEqual([path.join(external, 'README.md'), first]);
  expect(reads).toHaveBeenCalledTimes(3);
});

it('scans different patterns rooted at the same physical directory independently', () => {
  const page = write('packages/ui/Page.jsx', '');
  write('packages/ui/README.md', '');
  const linked = path.join(root, 'projects/linked');
  fs.symlinkSync(path.join(root, 'packages/ui'), linked, 'junction');
  expect(
    matchFiles(cwd, ['../../packages/ui/**/*.jsx', '../linked/**/*.md']).sort()
  ).toEqual([page, path.join(linked, 'README.md')]);
});

it('matches generated and explicitly named files even with ignore rules on disk', () => {
  write('.gitignore', 'generated/\nnode_modules/\n');
  const generated = write('packages/ui/generated/Labels.jsx', '');
  const local = write('projects/web/src/New.jsx', '');
  const vendor = write('packages/ui/node_modules/lib/Label.jsx', '');
  expect(
    matchFiles(cwd, [
      'src/**',
      '../../packages/./ui/**/*.jsx',
      '../../packages/ui/node_modules/lib/Label.jsx',
    ]).sort()
  ).toEqual([generated, vendor, local]);
});

it('keeps explicitly selected hidden sources and normalizes relative exclusions', () => {
  const page = write('packages/ui/.generated/Page.jsx', '');
  write('packages/ui/.generated/test/Excluded.jsx', '');
  const dots = './'.repeat(2048);
  expect(
    matchFiles(cwd, [
      `${dots}../../packages/${dots}ui/.generated/**/*.jsx`,
      `!${dots}**/test/**`,
    ])
  ).toEqual([page]);
});

it('applies recursive exclusions at each parent depth, including to named files', () => {
  const page = write('projects/admin/page.ts', '');
  const shared = write('packages/ui/src/button.tsx', '');
  write('projects/admin/page.test.ts', '');
  write('packages/ui/src/button.test.tsx', '');
  write('packages/ui/src/hidden.ts', '');
  expect(
    matchFiles(cwd, [
      './../admin/*.ts',
      '../../packages/*/src/**/*.{ts,tsx}',
      '../../packages/ui/src/button.test.tsx',
      '!**/*.test.{ts,tsx}',
      '!../../packages/ui/src/hidden.ts',
    ]).sort()
  ).toEqual([shared, page]);
});

it('keeps explicitly linked source roots and scans real files regardless of directory name', () => {
  const file = write('packages/ui/node_modules/lib/index.ts', '');
  const other = write('packages/ui/my_node_modules/page.ts', '');
  const named = write('projects/web/node_modules/shared/page.ts', '');
  write('projects/web/node_modules/shared/skip.ts', '');
  const ordinary = write('projects/web/node_modules/unrelated/page.ts', '');
  write('shared/page.ts', '');
  const linked = path.join(root, 'projects/linked');
  fs.symlinkSync(path.join(root, 'shared'), linked, 'junction');
  expect(
    matchFiles(cwd, [
      '../../packages/**',
      '../../packages/ui/node_modules/lib/index.ts',
      '**/*.ts',
      'node_modules/shared/**/*.ts',
      '!**/skip.ts',
      '../linked/**/*.ts',
    ]).sort()
  ).toEqual([other, file, path.join(linked, 'page.ts'), named, ordinary]);
});

it('handles each parent and explicit dependency in brace alternatives', () => {
  const page = write('projects/admin/page.ts', '');
  const shared = write('packages/ui/src/button.ts', '');
  const explicit = write('packages/ui/node_modules/pkg/index.ts', '');
  write('projects/admin/page.test.ts', '');
  write('packages/ui/node_modules/other/index.ts', '');
  expect(
    matchFiles(cwd, [
      '{src,../admin}/**/*.ts',
      '../../packages/*/{src,node_modules/pkg}/**/*.ts',
      '!**/*.test.ts',
    ]).sort()
  ).toEqual([explicit, shared, page]);
});

it('keeps both source and dependency files named in a positive extglob', () => {
  const source = write('packages/ui/src/pkg/Button.jsx', '');
  const dependency = write('packages/ui/node_modules/pkg/Label.jsx', '');
  const readme = write('packages/ui/node_modules/pkg/README.md', '');
  const pattern = '../../packages/ui/@(src|node_modules)/pkg/*.{jsx,md}';
  expect(matchFiles(cwd, [pattern]).sort()).toEqual([
    dependency,
    readme,
    source,
  ]);
  expect(matchFiles(cwd, [pattern, '!**/node_modules/**'])).toEqual([source]);
});

it.each([
  ['@(node_modules|src)', true],
  ['@(src|my_node_modules)', false],
  ['!(node_modules)', false],
])('respects directory selection under %s', (directory, explicit) => {
  const source = write('packages/ui/src/Button.jsx', '');
  const dependency = write('packages/ui/node_modules/Label.jsx', '');
  const nested = write('packages/ui/src/child/node_modules/Other.jsx', '');
  expect(
    matchFiles(cwd, [`../../packages/ui/${directory}/**/*.jsx`]).sort()
  ).toEqual(explicit ? [dependency, source, nested] : [source, nested]);
});

it('keeps character classes in sibling alternatives of a named dependency', () => {
  const source = write('packages/ui/src1/pkg/Button.jsx', '');
  const dependency = write('packages/ui/node_modules/pkg/Label.jsx', '');
  write('packages/ui/src0/pkg/Ignored.jsx', '');
  const pattern = '../../packages/ui/@(src[1-9]|node_modules)/pkg/*.jsx';
  expect(matchFiles(cwd, [pattern]).sort()).toEqual([dependency, source]);
  expect(matchFiles(cwd, [pattern, '!**/node_modules/**'])).toEqual([source]);
});

it('visits a workspace once when a second path links to it', () => {
  const source = write('packages/ui/src/pkg/Button.jsx', '');
  const dependency = write('packages/ui/node_modules/pkg/Label.jsx', '');
  const other = path.join(root, 'packages/other/node_modules');
  fs.mkdirSync(other, { recursive: true });
  fs.symlinkSync(
    path.join(root, 'packages/ui'),
    path.join(other, 'ui'),
    'junction'
  );
  const pattern = '../../packages/**/ui/@(src|node_modules)/pkg/*.jsx';
  expect(matchFiles(cwd, [pattern]).sort()).toEqual([dependency, source]);
  expect(
    reads.mock.calls.map(([dir]) => path.resolve(String(dir)))
  ).not.toContain(path.join(other, 'ui'));
});

it('matches zero or more workspace levels before a dependency', () => {
  const direct = write('packages/node_modules/pkg/index.jsx', '');
  const nested = write('packages/ui/node_modules/pkg/index.jsx', '');
  const child = write(
    'packages/ui/node_modules/pkg/node_modules/pkg/index.jsx',
    ''
  );
  const pattern = '../../packages/**/node_modules/pkg/*.jsx';
  expect(matchFiles(cwd, [pattern]).sort()).toEqual([direct, nested, child]);
  expect(matchFiles(cwd, [pattern, '!**/node_modules/**'])).toEqual([]);
});

it.each([
  '!**/node_modules/**',
  '!**/node_modules/**/*',
  '!../../packages/test/**/*',
])('does not walk dependency trees excluded by %s', (exclude) => {
  const source = write('packages/ui/src/page.ts', '');
  write('packages/test/node_modules/dep/index.ts', '');
  write('packages/test/node_modules/.pnpm/lib/index.ts', '');
  expect(
    matchFiles(cwd, ['../../packages/**/@(src|node_modules)/**/*.ts', exclude])
  ).toEqual([source]);
  expect(
    reads.mock.calls.filter(([dir]) =>
      String(dir).split(path.sep).includes('node_modules')
    )
  ).toEqual([]);
});

it.each([
  ['../../packages/**/!(test)/node_modules/pkg/*.ts'],
  ['../../packages/**/ui/node_modules/pkg/*.ts', '!../../packages/*'],
])('matches through the dependency directory for %s', (...patterns) => {
  const file = write('packages/ui/node_modules/pkg/index.ts', '');
  write('packages/test/node_modules/pkg/index.ts', '');
  expect(matchFiles(cwd, patterns)).toEqual([file]);
});

it.each(['!../../packages/ui/*', '!../../packages/ui/node_*'])(
  'keeps deeper files under a shallow exclusion %s',
  (exclude) => {
    const source = write('packages/ui/src/pkg/a.ts', '');
    const dependency = write('packages/ui/node_modules/pkg/b.ts', '');
    write('packages/ui/node_modules/pkg/b.test.ts', '');
    const files = matchFiles(cwd, [
      '../../packages/**/ui/@(src|node_modules)/pkg/*.ts',
      exclude,
      '!**/*.test.ts',
    ]);
    expect(files.sort()).toEqual([dependency, source]);
  }
);

it('does not let an earlier alias hide the original path', () => {
  const page = write('packages/ui/src/Page.jsx', '');
  fs.symlinkSync(
    path.dirname(page),
    path.join(root, 'packages/alias'),
    'junction'
  );
  expect(matchFiles(cwd, ['../../packages/**/src/*.jsx'])).toEqual([page]);
  expect(matchFiles(cwd, ['../../packages/**/*.jsx'])).toEqual([page]);
});

it('preserves an explicit linked root alongside a project-wide glob', () => {
  const page = write('projects/web/src/Page.jsx', '');
  write('projects/web/src/README.md', '');
  const alias = path.join(cwd, 'alias');
  fs.symlinkSync(path.dirname(page), alias, 'junction');
  expect(matchFiles(cwd, ['**/*.jsx', 'alias/*.md']).sort()).toEqual([
    path.join(alias, 'README.md'),
    page,
  ]);
});

it('matches visible aliases of hidden or differently named source directories', () => {
  const hidden = write('projects/web/src/.generated/components/Page.jsx', '');
  const sibling = write('packages/shared/components/Page.jsx', '');
  const visible = path.join(cwd, 'src/components');
  const linked = path.join(root, 'packages/ui/src');
  fs.mkdirSync(path.dirname(linked), { recursive: true });
  fs.symlinkSync(path.dirname(hidden), visible, 'junction');
  fs.symlinkSync(path.dirname(sibling), linked, 'junction');

  expect(matchFiles(cwd, ['src/**/*.jsx'])).toEqual([
    path.join(visible, 'Page.jsx'),
  ]);
  expect(matchFiles(cwd, ['../../packages/*/src/**/*.jsx'])).toEqual([
    path.join(linked, 'Page.jsx'),
  ]);
});

it('checks the glob against both external aliases before choosing a path', () => {
  const external = path.dirname(write('external/Page.jsx', ''));
  fs.mkdirSync(path.join(cwd, 'src'));
  for (const name of ['a', 'pages']) {
    fs.symlinkSync(external, path.join(cwd, 'src', name), 'junction');
  }
  expect(matchFiles(cwd, ['src/**/pages/*.jsx'])).toEqual([
    path.join(cwd, 'src/pages/Page.jsx'),
  ]);
});

it.each(['!src/!(components)/**/*', '!src/**/!(components)/**/*'])(
  'keeps top-level files with %s',
  (exclude) => {
    const app = write('projects/web/src/App.tsx', '');
    const page = write('projects/web/src/components/Page.tsx', '');
    write('projects/web/src/ignored/Other.tsx', '');
    expect(matchFiles(cwd, ['src/**/*.tsx', exclude]).sort()).toEqual([
      app,
      page,
    ]);
  }
);

it.each([
  ['{src,./../admin}/**/*.ts'],
  ['**/*.ts', '././../admin/**/*.ts'],
  ['**/*.ts', '{src,././../admin}/**/*.ts'],
])('applies exclusions to normalized parent roots with %s', (...patterns) => {
  const page = write('projects/admin/Page.ts', '');
  write('projects/admin/node_modules/lib/Vendor.ts', '');
  write('projects/admin/test/Example.ts', '');
  expect(
    matchFiles(cwd, [...patterns, '!**/node_modules/**', '!**/test/**'])
  ).toEqual([page]);
});

it('keeps hidden directories selected through an extglob', () => {
  const panel = write('projects/web/src/.generated/Panel.ts', '');
  const page = write('projects/web/src/components/Page.ts', '');
  expect(
    matchFiles(cwd, ['src/@(components|.generated)/**/*.ts']).sort()
  ).toEqual([panel, page]);
});

it('walks a shared root once for a project-wide extension list', () => {
  const a = write('projects/web/src/a.js', '');
  const b = write('projects/web/src/b.tsx', '');
  reads.mockClear();
  expect(matchFiles(cwd, ['**/*.{js,jsx,ts,tsx}']).sort()).toEqual([a, b]);
  expect(reads).toHaveBeenCalledTimes(2);
});

it.each(['alias/**', 'alias/Page.ts'])(
  'prefers the real path when a second root selects %s',
  (alias) => {
    const page = write('projects/web/real/Page.ts', '');
    fs.symlinkSync(path.dirname(page), path.join(cwd, 'alias'), 'junction');
    expect(matchFiles(cwd, ['real/**', alias])).toEqual([page]);
    expect(matchFiles(cwd, [alias, 'real/**'])).toEqual([page]);
  }
);

it('distinguishes matching basenames across a linked root and a local directory', () => {
  const local = write('projects/web/components/Page.ts', '');
  const shared = write('shared/components/Page.ts', '');
  fs.mkdirSync(path.join(root, 'shared/src'));
  fs.symlinkSync(
    path.dirname(shared),
    path.join(root, 'shared/src/ui'),
    'junction'
  );
  fs.symlinkSync(
    path.join(root, 'shared/src'),
    path.join(cwd, 'src'),
    'junction'
  );
  expect(matchFiles(cwd, ['src/**/*.ts', 'components/**/*.ts']).sort()).toEqual(
    [local, path.join(cwd, 'src/ui/Page.ts')]
  );
});

it.each(['directory', 'file'])(
  'keeps a nested %s link after an earlier alias misses the glob',
  (kind) => {
    if (kind === 'file' && process.platform === 'win32') return;
    const home = write('packages/team/ui/src/Home.ts', '');
    const page = write('external/Page.ts', '');
    const dir = path.dirname(home);
    fs.symlinkSync(dir, path.join(root, 'packages/alias'), 'junction');
    if (kind === 'file')
      fs.symlinkSync(page, path.join(dir, 'Page.ts'), 'file');
    else
      fs.symlinkSync(
        path.dirname(page),
        path.join(dir, 'components'),
        'junction'
      );
    const files = matchFiles(cwd, ['../../packages/**/src/**/*.ts']);
    expect(files.sort()).toEqual([
      home,
      path.join(dir, kind === 'file' ? 'Page.ts' : 'components/Page.ts'),
    ]);
  }
);

it('stops a link back to the workspace before expanding its children', () => {
  for (const name of ['a', 'b', 'c']) {
    const file = write(`packages/${name}/Page.ts`, '');
    fs.symlinkSync(
      path.join(root, 'packages'),
      path.join(path.dirname(file), 'back'),
      'junction'
    );
  }
  const resolve = vi.spyOn(fs.realpathSync, 'native');
  try {
    expect(matchFiles(cwd, ['../../packages/**/*.ts'])).toHaveLength(3);
    expect(resolve).toHaveBeenCalledTimes(7);
  } finally {
    resolve.mockRestore();
  }
});

it('preserves a narrower glob when a broad pattern reaches its alias first', () => {
  const home = write('projects/web/pkg-ui/src/Home.ts', '');
  const external = path.dirname(write('external/Page.ts', ''));
  fs.symlinkSync(external, path.join(cwd, 'pkg-ui/src/components'), 'junction');
  fs.symlinkSync(path.dirname(home), path.join(cwd, 'alias'), 'junction');
  const expected = [home, path.join(cwd, 'pkg-ui/src/components/Page.ts')];
  expect(matchFiles(cwd, ['pkg-*/src/**/*.ts']).sort()).toEqual(expected);
  expect(matchFiles(cwd, ['pkg-*/src/**/*.ts', '**/*.js']).sort()).toEqual(
    expected
  );
});

it.each(['**', '**/*'])(
  'keeps linked descendants of a matching src/%s',
  (suffix) => {
    const home = write('packages/ui/src/Home.ts', '');
    write('packages/shared/cards/Page.ts', '');
    const link = path.join(root, 'packages/ui/src/components');
    fs.symlinkSync(path.join(root, 'packages/shared'), link, 'junction');
    expect(matchFiles(cwd, [`../../packages/**/src/${suffix}`]).sort()).toEqual(
      [home, path.join(link, 'cards/Page.ts')]
    );
  }
);

it.each(['../*/src/**/*.ts', '../../packages/*/src/**/*.ts'])(
  'keeps the logical workspace prefix in %s',
  (pattern) => {
    const home = write('packages/web/src/Home.ts', '');
    write('packages/shared/Page.ts', '');
    const link = path.join(root, 'packages/ui/src');
    fs.mkdirSync(path.dirname(link));
    fs.symlinkSync(path.join(root, 'packages/shared'), link, 'junction');
    expect(
      matchFiles(path.join(root, 'packages/web'), [pattern]).sort()
    ).toEqual([path.join(link, 'Page.ts'), home]);
  }
);

it('distinguishes aliases in an extglob spanning directories', () => {
  write('shared/landing/Welcome.ts', '');
  write('shared/settings/Profile.ts', '');
  fs.mkdirSync(path.join(cwd, 'src'));
  for (const name of ['admin', 'web']) {
    fs.symlinkSync(
      path.join(root, 'shared'),
      path.join(cwd, 'src', name),
      'junction'
    );
  }
  expect(
    matchFiles(cwd, ['src/**/@(web/landing|admin/settings)/**/*.ts']).sort()
  ).toEqual([
    path.join(cwd, 'src/admin/settings/Profile.ts'),
    path.join(cwd, 'src/web/landing/Welcome.ts'),
  ]);
});

it('applies recursive exclusions to explicit parent files mixed with local files', () => {
  const home = write('projects/web/Home.ts', '');
  write('projects/admin/test/Page.ts', '');
  expect(
    matchFiles(cwd, ['Home.ts', '././../admin/test/Page.ts', '!**/test/**'])
  ).toEqual([home]);
});

it('keeps a route to a linked page that is cyclic only through a different workspace', () => {
  const home = write('packages/ui/src/Home.ts', '');
  write('packages/app/Page.ts', '');
  fs.mkdirSync(path.join(root, 'shared'));
  fs.symlinkSync(
    path.join(root, 'packages/app'),
    path.join(root, 'shared/components'),
    'junction'
  );
  for (const dir of ['packages/app/src', 'packages/ui/src/lib']) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
    fs.symlinkSync(
      path.join(root, 'shared'),
      path.join(root, dir, 'shared'),
      'junction'
    );
  }
  expect(matchFiles(cwd, ['../../packages/**/src/**/*.ts']).sort()).toEqual([
    home,
    path.join(root, 'packages/ui/src/lib/shared/components/Page.ts'),
  ]);
});

it('keeps an included alias of an excluded path below a hidden root', () => {
  const page = write('shared/Page.ts', '');
  for (const dir of ['node_modules', 'workspaces']) {
    const parent = path.join(cwd, 'src/.generated', dir);
    fs.mkdirSync(parent, { recursive: true });
    fs.symlinkSync(path.dirname(page), path.join(parent, 'ui'), 'junction');
  }
  expect(
    matchFiles(cwd, ['src/.generated/**/*.ts', '!**/node_modules/**'])
  ).toEqual([path.join(cwd, 'src/.generated/workspaces/ui/Page.ts')]);
});

it('keeps the uncollapsed workspace prefix for linked directories', () => {
  const page = write('packages/shared/Page.ts', '');
  const src = path.join(root, 'packages/ui/src');
  fs.mkdirSync(src, { recursive: true });
  fs.symlinkSync(path.dirname(page), path.join(src, 'alias'), 'junction');
  expect(matchFiles(cwd, ['../../packages/ui/../**/src/**/*.ts'])).toEqual([
    path.join(src, 'alias/Page.ts'),
  ]);
});

it('preserves explicit character classes that match hidden directories', () => {
  const page = write('projects/web/.generated/Page.ts', '');
  expect(matchFiles(cwd, ['[.]generated/**/*.ts'])).toEqual([page]);
});

it.each(['web|admin|web/landing', 'web/landing|admin|web'])(
  'keeps the partial branch in @(%s)',
  (branches) => {
    write('shared/landing/Page.ts', '');
    fs.mkdirSync(path.join(cwd, 'src'));
    for (const name of ['admin', 'web'])
      fs.symlinkSync(
        path.join(root, 'shared'),
        path.join(cwd, 'src', name),
        'junction'
      );
    expect(matchFiles(cwd, [`src/**/@(${branches})/*.ts`])).toEqual([
      path.join(cwd, 'src/web/landing/Page.ts'),
    ]);
  }
);
