import { createHash } from 'node:crypto';
import { Command } from 'commander';
import fg from 'fast-glob';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { logger } from '../../console/logger.js';
import { logErrorAndExit } from '../../console/logging.js';
import { warnReactPackageCompatibility } from '../../utils/reactPackageCompatibility.js';
import { BaseCLI } from '../base.js';

vi.mock('../../utils/reactPackageCompatibility.js', () => ({
  warnReactPackageCompatibility: vi.fn(),
}));
vi.mock('../../console/logging.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../console/logging.js')>()),
  exitSync: vi.fn((code: number): never => {
    throw new Error(`exit ${code}`);
  }),
  logErrorAndExit: vi.fn((message: string) => {
    throw new Error(message);
  }),
}));

function createProgram(): Command {
  const program = new Command().exitOverride();
  new BaseCLI(program, 'base');
  return program;
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('root options and hooks', () => {
  function createProgramWithCommands(): Command {
    const program = createProgram();
    program.command('download').action(() => {});
    program.command('translate').action(() => {});
    program.command('noop').action(() => {});
    program
      .command('group')
      .command('translate')
      .action(() => {});
    return program;
  }

  it.each([
    [['--quiet', 'noop'], true],
    [['noop', '--quiet'], true],
    [['noop', '-q'], true],
    [['noop'], false],
  ])('applies quiet=%s to the logger for %j', async (args, quiet) => {
    const setQuiet = vi.spyOn(logger, 'setQuiet');

    await createProgramWithCommands().parseAsync(args, { from: 'user' });

    expect(setQuiet).toHaveBeenCalledExactlyOnceWith(quiet);
    logger.setQuiet(false);
  });

  it.each([
    ['translation commands', ['translate'], false],
    ['downloading unstaged translations', ['download'], false],
    [
      'the suppression flag',
      ['translate', '--suppress-id-compatibility-warning'],
      true,
    ],
  ])(
    'checks React package compatibility before %s',
    async (_case, args, suppressed) => {
      await createProgramWithCommands().parseAsync(args, { from: 'user' });

      expect(warnReactPackageCompatibility).toHaveBeenCalledWith(suppressed);
    }
  );

  it.each([
    ['unrelated commands', ['noop']],
    ['nested commands with colliding leaf names', ['group', 'translate']],
  ])(
    'does not check React package compatibility for %s',
    async (_case, args) => {
      await createProgramWithCommands().parseAsync(args, { from: 'user' });

      expect(warnReactPackageCompatibility).not.toHaveBeenCalled();
    }
  );
});

const json = (value: unknown) => JSON.stringify(value, null, 2);

describe('gt git merge-driver command', () => {
  let tempDir: string | null = null;

  beforeEach(() => {
    vi.spyOn(logger, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    if (tempDir) {
      fs.rmSync(tempDir, { recursive: true, force: true });
      tempDir = null;
    }
  });

  function writeMergeFiles(base: unknown, ours: unknown, theirs: unknown) {
    tempDir = fs.mkdtempSync(path.join(tmpdir(), 'gt-merge-cli-'));
    const basePath = path.join(tempDir, 'base.json');
    const oursPath = path.join(tempDir, 'ours.json');
    const theirsPath = path.join(tempDir, 'theirs.json');
    fs.writeFileSync(basePath, json(base));
    fs.writeFileSync(oursPath, json(ours));
    fs.writeFileSync(theirsPath, json(theirs));
    return { basePath, oursPath, theirsPath };
  }

  it('exits with code 1 for unknown driver names', async () => {
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);

    await expect(
      createProgram().parseAsync(
        ['git', 'merge-driver', 'bogus', 'a', 'b', 'c'],
        {
          from: 'user',
        }
      )
    ).rejects.toMatchObject({
      code: 'commander.invalidArgument',
      exitCode: 1,
      message: expect.stringContaining('Allowed choices are gt-lock, gtjson'),
    });
  });

  it('merges and writes the ours file for a clean gtjson merge', async () => {
    const { basePath, oursPath, theirsPath } = writeMergeFiles(
      { hello: 'Hello' },
      { hello: 'Hello', bye: 'Bye' },
      { hello: 'Hello', nav: 'Nav' }
    );

    await createProgram().parseAsync(
      ['git', 'merge-driver', 'gtjson', basePath, oursPath, theirsPath],
      { from: 'user' }
    );

    expect(fs.readFileSync(oursPath, 'utf8')).toBe(
      json({ hello: 'Hello', bye: 'Bye', nav: 'Nav' }) + '\n'
    );
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('exits with code 1 and reports the reason on conflict', async () => {
    const { basePath, oursPath, theirsPath } = writeMergeFiles(
      { hello: 'Hello' },
      { hello: 'Hi' },
      { hello: 'Hola' }
    );

    await expect(
      createProgram().parseAsync(
        ['git', 'merge-driver', 'gt-lock', basePath, oursPath, theirsPath],
        { from: 'user' }
      )
    ).rejects.toThrow('exit 1');
    expect(logger.error).toHaveBeenCalledWith(
      'base gt-lock.json contains unsupported top-level fields'
    );
    expect(fs.readFileSync(oursPath, 'utf8')).toBe(json({ hello: 'Hi' }));
  });
});

describe('workspace root setup guard', () => {
  const originalCwd = process.cwd();
  let workspaceRoot: string;
  let packageJsonContents: string;

  beforeEach(() => {
    workspaceRoot = fs.mkdtempSync(path.join(tmpdir(), 'gt-workspace-setup-'));
    packageJsonContents = JSON.stringify(
      { name: 'example-monorepo', private: true },
      null,
      2
    );
    fs.writeFileSync(
      path.join(workspaceRoot, 'package.json'),
      packageJsonContents
    );
    fs.writeFileSync(
      path.join(workspaceRoot, 'pnpm-workspace.yaml'),
      "packages:\n  - 'apps/*'\n"
    );
    process.chdir(workspaceRoot);
    vi.spyOn(process, 'cwd').mockReturnValue(workspaceRoot);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    fs.rmSync(workspaceRoot, { recursive: true, force: true });
  });

  it.each(['init', 'configure'])(
    'stops %s before changing the workspace',
    async (command) => {
      await expect(
        createProgram().parseAsync([command], { from: 'user' })
      ).rejects.toThrow(
        'The setup wizard cannot run from a monorepo workspace root'
      );

      expect(logErrorAndExit).toHaveBeenCalledWith(
        expect.stringContaining(
          "Change to that app's directory and rerun `npx gt@latest`."
        )
      );
      expect(fs.existsSync(path.join(workspaceRoot, 'gt.config.json'))).toBe(
        false
      );
      expect(
        fs.readFileSync(path.join(workspaceRoot, 'package.json'), 'utf8')
      ).toBe(packageJsonContents);
    }
  );

  it.each([
    [
      'a pnpm list with child packages',
      "packages:\n  - '.'\n  - 'apps/*'\n",
      {},
    ],
    ['package.json workspaces', undefined, { workspaces: ['packages/*'] }],
    [
      'Yarn workspaces.packages',
      undefined,
      { workspaces: { packages: ['packages/*'] } },
    ],
    ['an unreadable pnpm-workspace.yaml', 'packages: [\n', {}],
  ])('stops configure at a monorepo root with %s', async (_case, pnpm, pkg) => {
    if (pnpm === undefined)
      fs.rmSync(path.join(workspaceRoot, 'pnpm-workspace.yaml'));
    else
      fs.writeFileSync(path.join(workspaceRoot, 'pnpm-workspace.yaml'), pnpm);
    fs.writeFileSync(
      path.join(workspaceRoot, 'package.json'),
      JSON.stringify({ name: 'example-monorepo', ...pkg })
    );

    await expect(
      createProgram().parseAsync(['configure', '--no-interactive'], {
        from: 'user',
      })
    ).rejects.toThrow(
      'The setup wizard cannot run from a monorepo workspace root'
    );
  });

  it.each([
    [
      'lists only the app itself',
      "packages:\n  - '.'\n\nenableGlobalVirtualStore: true\nhoist: false\n",
    ],
    ['only holds settings', 'enableGlobalVirtualStore: true\n'],
  ])(
    'runs setup in a single app whose pnpm-workspace.yaml %s',
    async (_case, pnpm) => {
      fs.writeFileSync(path.join(workspaceRoot, 'pnpm-workspace.yaml'), pnpm);

      for (const command of ['init', 'configure']) {
        // Past the guard, the noninteractive run stops on its missing
        // answers before changing any file.
        await expect(
          createProgram().parseAsync([command, '--no-interactive'], {
            from: 'user',
          })
        ).rejects.toThrow('Setup needs these options');
      }
      expect(fs.existsSync(path.join(workspaceRoot, 'gt.config.json'))).toBe(
        false
      );
    }
  );

  it.each(['init', 'configure'])(
    'stops %s for Electron applications',
    async (command) => {
      packageJsonContents = JSON.stringify({
        name: 'example-electron-app',
        devDependencies: { electron: '^40.0.0' },
      });
      fs.writeFileSync(
        path.join(workspaceRoot, 'package.json'),
        packageJsonContents
      );
      fs.rmSync(path.join(workspaceRoot, 'pnpm-workspace.yaml'));

      await expect(
        createProgram().parseAsync([command], { from: 'user' })
      ).rejects.toThrow(
        'The automatic setup wizard is not ready for Electron applications'
      );

      expect(logErrorAndExit).toHaveBeenCalledWith(
        expect.stringContaining('https://generaltranslation.com/docs/react')
      );
      expect(fs.existsSync(path.join(workspaceRoot, 'gt.config.json'))).toBe(
        false
      );
      expect(
        fs.readFileSync(path.join(workspaceRoot, 'package.json'), 'utf8')
      ).toBe(packageJsonContents);
    }
  );
});

describe('gt extract', () => {
  const cwd = process.cwd();
  const exitCode = process.exitCode;
  let root: string;
  let stdout: string;
  let stderr: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(tmpdir(), 'gt-manifest-'));
    process.chdir(root);
    fs.mkdirSync('src');
    stdout = stderr = '';
    vi.spyOn(process.stdout, 'write').mockImplementation((data) => {
      stdout += String(data);
      return true;
    });
    vi.spyOn(process.stderr, 'write').mockImplementation((data) => {
      stderr += String(data);
      return true;
    });
  });

  afterEach(() => {
    process.chdir(cwd);
    process.exitCode = exitCode;
    fs.rmSync(root, { recursive: true, force: true });
  });

  function run(...args: string[]) {
    return createProgram().parseAsync(['extract', ...args], {
      from: 'user',
    });
  }

  it.each([
    { args: [] },
    { args: ['-c', 'gt.config.json', 'src', '-o', 'manifest.json'] },
  ])(
    'rejects autoderive before writing a manifest for $args',
    async ({ args }) => {
      fs.writeFileSync(
        'gt.config.json',
        json({ files: { gt: { parsingFlags: { autoderive: true } } } })
      );
      fs.writeFileSync(
        'src/view.tsx',
        "import {T} from 'gt-next'; <T>{false}</T>;"
      );
      await expect(run(...args)).rejects.toThrow(/autoderive/);
      expect(stdout).toBe('');
      expect(fs.existsSync('manifest.json')).toBe(false);
    }
  );

  it('rejects unsupported output formats before writing a file', async () => {
    await expect(
      run('--format', 'invalid', '-o', 'output.json')
    ).rejects.toThrow(/--format/);
    expect(stdout).toBe('');
    expect(fs.existsSync('output.json')).toBe(false);
  });

  it('prints reproducible JSON without credentials, configuration or writes', async () => {
    const code = "import { t } from 'gt-i18n';\r\nt`Read`; t`Read`;";
    fs.writeFileSync('src/view.ts', code);
    fs.writeFileSync('src/empty.ts', '');
    fs.writeFileSync('src/types.d.ts', 'declare const name: string;');
    const files = fs.readdirSync('.', { recursive: true });
    await run();
    const first = stdout;
    expect(stderr).toBe('');
    const manifest = JSON.parse(first);
    expect(manifest).toMatchObject({
      format: 'gt-extract-manifest',
      version: 1,
      incomplete: false,
      files: [
        { path: 'src/empty.ts', sites: [], diagnostics: [] },
        {
          path: 'src/view.ts',
          diagnostics: [],
          sites: [
            {
              start: code.indexOf('t`'),
              end: code.indexOf('t`') + 7,
              kind: 'direct',
              resolution: 'exact',
            },
            {
              start: code.lastIndexOf('t`'),
              end: code.lastIndexOf('t`') + 7,
              kind: 'direct',
              resolution: 'exact',
            },
          ],
        },
      ],
    });
    const [a, b] = manifest.files[1].sites;
    expect(a.id).not.toEqual(b.id);
    expect(a.hashes).toEqual(b.hashes);
    stdout = '';
    await run('--format', 'manifest');
    expect(stdout).toBe(first);
    stdout = '';
    await run('src/view.ts', 'src', '-o', '-');
    expect(JSON.parse(stdout).files).toEqual(manifest.files);
    expect(JSON.parse(stdout).scope.include).toEqual([
      'src/view.ts',
      'src/**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts}',
    ]);
    expect(fs.readdirSync('.', { recursive: true })).toEqual(files);
  });

  it('keeps the original digest and offsets when TypeScript drops a UTF-8 BOM', async () => {
    fs.writeFileSync(
      'tsconfig.json',
      json({ compilerOptions: { strict: true } })
    );
    const expression = 't`Hello ${derive(role)}`';
    const source =
      "\uFEFFimport {t, derive} from 'gt-node'; declare const role: 'a' | 'b';\r\n" +
      expression +
      ';';
    fs.writeFileSync('src/role.ts', source);
    await run();
    const start = source.indexOf(expression);
    expect(JSON.parse(stdout)).toMatchObject({
      incomplete: false,
      files: [
        {
          path: 'src/role.ts',
          digest: createHash('sha256').update(source).digest('hex'),
          sites: [
            { start, end: start + expression.length, resolution: 'finite' },
          ],
          diagnostics: [],
        },
      ],
    });
  });

  it.each(['**/generated', '**/generated/**'])(
    'preserves POSIX character classes and prunes %s',
    async (exclude) => {
      fs.mkdirSync('src/app/generated', { recursive: true });
      fs.writeFileSync('src/app/Card.jsx', '');
      fs.writeFileSync('src/app/view.jsx', 'invalid =');
      fs.writeFileSync('src/app/generated/utils.js', 'invalid =');
      const include = ['src/app/[[:upper:]]*.jsx', 'src/**/*.js'];
      fs.writeFileSync(
        'gt.config.json',
        json({ src: [...include, '!' + exclude] })
      );
      await run();
      const manifest = JSON.parse(stdout);
      expect(manifest.scope.include).toEqual(include);
      expect(manifest.scope.exclude).toContain(exclude);
      expect(manifest.files.map((file: { path: string }) => file.path)).toEqual(
        ['src/app/Card.jsx']
      );
      expect(manifest.incomplete).toBe(false);
    }
  );

  it('uses config scope and writes only a dedicated manifest, preserving local translations', async () => {
    fs.writeFileSync(
      'custom.json',
      json({ src: ['shared'], files: { gt: { output: '[locale].json' } } })
    );
    fs.mkdirSync('shared');
    fs.writeFileSync(
      'shared/card.mjs',
      "import {t, derive} from 'gt-node'; t`View ${derive(ok ? 'A' : 'B')}`;"
    );
    fs.writeFileSync('src/broken.js', 'const =');
    fs.writeFileSync('fr.json', '{}');
    const output = '.gt/readers.json';
    await run('-c', 'custom', '-o', output);
    const before = JSON.parse(fs.readFileSync(output, 'utf8'));
    expect(before.files).toMatchObject([
      { path: 'shared/card.mjs', sites: [{ resolution: 'finite' }] },
    ]);
    fs.appendFileSync('shared/card.mjs', '\n');
    await run('--config', 'custom.json', '--output', output);
    const after = JSON.parse(fs.readFileSync(output, 'utf8'));
    expect(after.files[0].digest).not.toBe(before.files[0].digest);
    expect(after.files[0].sites).toEqual(before.files[0].sites);
    expect(stdout).toBe('');
    await expect(run('shared', '-o', 'fr.json')).rejects.toThrow(
      /not an extraction manifest/
    );
    expect(fs.readFileSync('fr.json', 'utf8')).toBe('{}');
    expect(fs.existsSync('gt-lock.json')).toBe(false);
  });

  it('retains useful sites when syntax and dynamic readers prevent a complete scan', async () => {
    fs.writeFileSync('src/a.ts', 'const =');
    fs.writeFileSync(
      'src/b.ts',
      "import {msg, t} from 'gt-i18n'; t`Save`; msg(input)"
    );
    await run();
    expect(process.exitCode).toBe(1);
    expect(stderr).toContain('could not be verified');
    expect(JSON.parse(stdout)).toMatchObject({
      incomplete: true,
      files: [
        { path: 'src/a.ts', diagnostics: [{ code: 'parse-error' }] },
        {
          path: 'src/b.ts',
          sites: [
            { resolution: 'exact' },
            { kind: 'deferred', resolution: 'unknown', hashes: [] },
          ],
        },
      ],
    });
  });

  it('includes installed library files only when explicitly selected', async () => {
    fs.mkdirSync('node_modules/widgets', { recursive: true });
    fs.writeFileSync('src/index.js', '');
    fs.writeFileSync(
      'node_modules/widgets/index.js',
      "import {T} from 'gt-react'; const title = <T>Title</T>;"
    );
    await run('.');
    expect(JSON.parse(stdout).files).toMatchObject([{ path: 'src/index.js' }]);
    stdout = '';
    fs.mkdirSync('node_modules/other');
    fs.writeFileSync('node_modules/other/index.js', '');
    await run('.', 'node_modules/widgets');
    const { scope } = JSON.parse(stdout);
    expect(fg.sync(scope.include, { ignore: scope.exclude })).toEqual([
      'src/index.js',
    ]);
    expect(
      fg.sync(scope.installed.include, { ignore: scope.installed.exclude })
    ).toEqual(['node_modules/widgets/index.js']);
    expect(JSON.parse(stdout).files).toMatchObject([
      { path: 'node_modules/widgets/index.js', sites: [{ kind: 'direct' }] },
      { path: 'src/index.js' },
    ]);
  });

  it.each([
    "import {T} from 'gt-next'; <T children={text}/>;",
    "import {T,Derive} from 'gt-next'; function label(){if(flag)return 'menu';} <T>Open <Derive>{label()}</Derive></T>;",
    "import {T,derive} from 'gt-next'; export function Header({menu,fallback}:{menu:boolean;fallback:'heading'|'title'}) { function label(){ if(menu) return 'menu'; return fallback; } return <T context={derive(label())}>Open</T>; }",
  ])('returns an incomplete manifest for %s', async (source) => {
    fs.writeFileSync('src/view.tsx', source);
    await run('src');
    expect(process.exitCode).toBe(1);
    expect(JSON.parse(stdout)).toMatchObject({
      incomplete: true,
      files: [
        {
          sites: [{ resolution: 'unknown' }],
          diagnostics: expect.arrayContaining([
            expect.objectContaining({ code: 'unresolved-reader' }),
          ]),
        },
      ],
    });
  });

  it('uses workspace-relative warning paths regardless of the invocation directory', async () => {
    fs.writeFileSync(
      'package.json',
      JSON.stringify({ workspaces: ['app', 'shared'] })
    );
    fs.mkdirSync('app/src', { recursive: true });
    fs.mkdirSync('shared');
    fs.writeFileSync('shared/shared.ts', '');
    fs.writeFileSync(
      'app/gt.config.json',
      JSON.stringify({ src: ['src', '../shared'] })
    );
    fs.writeFileSync(
      'app/src/page.ts',
      "import {useGT} from 'gt-next';const t=useGT();unknown({t});"
    );
    await run('-c', 'app/gt.config.json');
    const output = stdout;
    expect(
      JSON.parse(output).files[0].diagnostics.some((d: { message: string }) =>
        d.message.includes('app/src/page.ts')
      )
    ).toBe(true);
    stdout = '';
    process.chdir('app');
    await run();
    expect(stdout).toBe(output);
  });

  it('marks helper evidence outside the selected files as followed', async () => {
    fs.writeFileSync('shared.js', 'export function label(t) {return t`Read`;}');
    fs.writeFileSync(
      'src/a.js',
      "import {useGT} from 'gt-next'; import { label } from '../shared'; const t = useGT(); label(t);"
    );
    await run('src');
    expect(JSON.parse(stdout).files).toMatchObject([
      { path: 'shared.js', followed: true, sites: [{ kind: 'direct' }] },
      { path: 'src/a.js', sites: [] },
    ]);
  });

  it.each([['missing'], ['src', 'missing/**/*.js'], ['src/**/*.vue']])(
    'rejects unmatched explicit inputs including %s',
    async (...args) => {
      fs.writeFileSync('src/view.ts', '');
      await expect(run(...args)).rejects.toThrow(/source/i);
      expect(stdout).toBe('');
    }
  );

  it('resolves configured sources at the app identically from the workspace and the app', async () => {
    fs.writeFileSync(
      'package.json',
      json({ workspaces: ['apps/*', 'packages/*'] })
    );
    fs.mkdirSync('apps/web/src', { recursive: true });
    fs.mkdirSync('packages/ui/src', { recursive: true });
    fs.writeFileSync(
      'apps/web/gt.config.json',
      json({
        src: [
          './src',
          '../../packages/ui/src',
          'optional/**/*.tsx',
          '!src/**/*.test.{ts,tsx}',
          '!../../packages/ui/src/test/**',
        ],
      })
    );
    fs.writeFileSync('apps/web/src/a.test.tsx', 'invalid =');
    fs.writeFileSync(
      'apps/web/src/a.tsx',
      "import {T} from 'gt-next'; export const a = <T>Hello</T>;"
    );
    fs.writeFileSync(
      'packages/ui/src/b.mts',
      "import {t} from 'gt-node'; t`World`;"
    );
    fs.writeFileSync('packages/ui/src/b.d.mts', '');
    fs.writeFileSync('packages/ui/src/.hidden.mjs', '');
    fs.mkdirSync('packages/ui/src/test');
    fs.writeFileSync('packages/ui/src/test/a.js', 'invalid =');
    await run('-c', 'apps/web/gt.config.json');
    const output = stdout;
    expect(output).not.toContain(root);
    expect(JSON.parse(output)).toMatchObject({
      incomplete: false,
      scope: {
        project: 'apps/web',
        include: [
          'apps/web/src/**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts}',
          'packages/ui/src/**/*.{js,jsx,ts,tsx,mjs,cjs,mts,cts}',
          'apps/web/optional/**/*.tsx',
        ],
        exclude: [
          '**/node_modules/**',
          '**/.next/**',
          '**/*.d.{ts,mts,cts}',
          'apps/web/src/**/*.test.{ts,tsx}',
          'packages/ui/src/test/**',
        ],
      },
      files: [
        { path: 'apps/web/src/a.tsx', sites: [{ kind: 'direct' }] },
        { path: 'packages/ui/src/b.mts', sites: [{ kind: 'direct' }] },
      ],
    });
    stdout = '';
    process.chdir('apps/web');
    await run('-o', '.gt/manifest.json');
    expect(fs.readFileSync('.gt/manifest.json', 'utf8')).toBe(output);
    await run('src\\a.tsx');
    expect(JSON.parse(stdout).files).toMatchObject([{ path: 'src/a.tsx' }]);
  });

  it('keeps discovered hidden config anchored at the app and supports literal route directories', async () => {
    fs.mkdirSync('.gt');
    fs.mkdirSync('src/[id]');
    fs.writeFileSync(
      '.gt/gt.config.json',
      json({ src: ['src/[id]', 'optional'] })
    );
    fs.writeFileSync('src/[id]/page.tsx', '');
    fs.writeFileSync('src/unrelated.ts', 'invalid =');
    await run();
    const first = stdout;
    expect(JSON.parse(first).files).toMatchObject([
      { path: 'src/[id]/page.tsx' },
    ]);
    stdout = '';
    await run('-c', '.gt/gt.config.json');
    expect(stdout).toBe(first);
  });

  it.each(['+(foo)', '@(foo)'])(
    'scans a literal directory named %s without a broader glob',
    async (dir) => {
      const file = 'src/' + dir + '/Title.jsx';
      fs.mkdirSync('src/' + dir);
      fs.writeFileSync(file, "import {T} from 'gt-next'; <T>Title</T>;");
      await run('src/' + dir);
      expect(JSON.parse(stdout)).toMatchObject({
        incomplete: false,
        files: [{ path: file, sites: [{ resolution: 'exact' }] }],
      });
    }
  );

  it('refuses traversal and linked directory prefixes', async () => {
    fs.writeFileSync('src/a.ts', '');
    fs.symlinkSync(path.resolve('src'), 'link', 'junction');
    await expect(run('C:/src/*.ts')).rejects.toThrow(/pattern|workspace/);
    await expect(run('src/bad:name.ts')).rejects.toThrow(/workspace/);
    await expect(run('../**/*.ts')).rejects.toThrow(/workspace/);
    await expect(run('link/**/*.ts')).rejects.toThrow(/symbolic link/);
    expect(stdout).toBe('');
  });
});
