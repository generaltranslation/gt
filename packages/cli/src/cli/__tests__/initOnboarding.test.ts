import { Command } from 'commander';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ApiError, ErrorCode } from '@generaltranslation/api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  createProject: vi.fn(),
  createProjectApiKey: vi.fn(),
  listOrgs: vi.fn(),
  listProjects: vi.fn(),
}));
vi.mock('generaltranslation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('generaltranslation')>()),
  GeneralTranslation: (await import('./forwardingGT.js')).forwardingGT(api),
}));
vi.mock('@generaltranslation/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@generaltranslation/auth')>()),
  createUserTokenProvider: vi.fn(() => ({})),
  hasLogin: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  whoAmI: vi.fn(),
}));
vi.mock('../../setup/detectFramework.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../setup/detectFramework.js')>()),
  detectFramework: vi.fn(),
}));
vi.mock('../../utils/installPackage.js', () => ({
  installPackage: vi.fn(),
}));
vi.mock('open', () => ({ default: vi.fn() }));
vi.mock('../../console/logging.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../console/logging.js')>()),
  displayHeader: vi.fn(),
  setBannerAnimation: vi.fn(),
  exitSync: vi.fn((code: number) => {
    throw new Error(`exit ${code}`);
  }),
  logErrorAndExit: vi.fn((message: string) => {
    throw new Error(message);
  }),
  promptConfirm: vi.fn(),
  promptGlobPatterns: vi.fn(),
  promptLocale: vi.fn(),
  promptLocaleList: vi.fn(),
  promptMultiSelect: vi.fn(),
  promptSelect: vi.fn(),
  promptText: vi.fn(),
}));
vi.mock('../../console/logger.js', () => ({
  logger: {
    createSpinner: vi.fn(() => ({
      start: vi.fn(),
      stop: vi.fn(),
      error: vi.fn(),
    })),
    debug: vi.fn(),
    endCommand: vi.fn(),
    error: vi.fn(),
    flush: vi.fn(),
    info: vi.fn(),
    message: vi.fn(),
    setAnimatedProgress: vi.fn(),
    setConsoleOutput: vi.fn(),
    setQuiet: vi.fn(),
    startCommand: vi.fn(),
    step: vi.fn(),
    success: vi.fn(),
    warn: vi.fn(),
  },
}));

import open from 'open';
import { hasLogin, login } from '@generaltranslation/auth';
import { logger } from '../../console/logger.js';
import * as logging from '../../console/logging.js';
import { createLoadTranslationsFile } from '../../fs/createLoadTranslationsFile.js';
import { detectFramework } from '../../setup/detectFramework.js';
import { resolveDevelopmentProject } from '../../setup/developmentCredentials.js';
import { OnboardingSession } from '../../setup/onboarding.js';
import type { Settings } from '../../types/index.js';
import { installPackage } from '../../utils/installPackage.js';
import { BaseCLI } from '../base.js';
import { main } from '../../index.js';

const prompts = [
  logging.promptConfirm,
  logging.promptGlobPatterns,
  logging.promptLocale,
  logging.promptLocaleList,
  logging.promptMultiSelect,
  logging.promptSelect,
  logging.promptText,
].map((prompt) => vi.mocked(prompt));
const projects = [
  { id: 'p1', name: 'Docs', orgId: 'o1', orgName: 'Acme' },
  { id: 'p2', name: 'App', orgId: 'o1', orgName: 'Acme' },
];
const SECRET_KEY = 'gtx-secret-development-key';
const GT_ENV = [
  'GT_API_KEY',
  'GT_PROJECT_ID',
  'GT_DEV_API_KEY',
  'NEXT_PUBLIC_GT_PROJECT_ID',
  'NEXT_PUBLIC_GT_DEV_API_KEY',
];
const originalTerminal = {
  stdin: process.stdin.isTTY,
  stdout: process.stdout.isTTY,
};

function setTerminal(isTTY: boolean): void {
  process.stdin.isTTY = isTTY;
  process.stdout.isTTY = isTTY;
}

/** Runs a command. Setup has no default locale to recommend, so the tests name one unless they test its absence. */
async function run(...args: string[]): Promise<void> {
  await runAsGiven(
    ...args,
    ...(args.includes('--default-locale') ? [] : ['--default-locale', 'en'])
  );
}

async function runAsGiven(...args: string[]): Promise<void> {
  const program = new Command().exitOverride();
  new BaseCLI(program, 'base');
  await program.parseAsync(args, { from: 'user' });
}

describe('init and configure onboarding', () => {
  const originalCwd = process.cwd();
  let appDirectory: string;
  let stdoutEvents: string[];
  const file = (name: string) => path.join(appDirectory, name);
  const readConfig = () =>
    JSON.parse(fs.readFileSync(file('gt.config.json'), 'utf8'));
  const events = () => stdoutEvents.map((line) => JSON.parse(line));

  function useFreshApp(
    packageJson: Record<string, unknown> = {
      name: 'example-app',
      dependencies: { 'gt-react': '*' },
      devDependencies: { gt: '*' },
    }
  ) {
    if (appDirectory) fs.rmSync(appDirectory, { recursive: true, force: true });
    appDirectory = fs.mkdtempSync(path.join(tmpdir(), 'gt-onboarding-'));
    fs.writeFileSync(file('package.json'), JSON.stringify(packageJson));
    process.chdir(appDirectory);
  }
  /** Stands in for the mocked install: setup only imports an installed plugin. */
  function installGTReact() {
    fs.mkdirSync(file('node_modules/gt-react'), { recursive: true });
    fs.writeFileSync(
      file('node_modules/gt-react/package.json'),
      JSON.stringify({ name: 'gt-react', exports: { './vite': './vite.mjs' } })
    );
  }

  beforeEach(() => {
    vi.clearAllMocks();
    for (const prompt of prompts) prompt.mockReset();
    for (const name of GT_ENV) vi.stubEnv(name, undefined);
    appDirectory = '';
    useFreshApp();
    vi.stubEnv('XDG_CONFIG_HOME', path.join(appDirectory, 'xdg-config'));
    vi.stubEnv('XDG_STATE_HOME', path.join(appDirectory, 'xdg-state'));
    setTerminal(true);
    vi.mocked(detectFramework).mockResolvedValue({ name: undefined });
    vi.mocked(hasLogin).mockResolvedValue(true);
    vi.mocked(api.listProjects).mockResolvedValue(projects);
    vi.mocked(api.createProjectApiKey).mockResolvedValue({
      id: 'key-id',
      name: 'Development key (gt init)',
      key: SECRET_KEY,
      permissions: ['project:translations:generate'],
      createdAt: '2026-01-01T00:00:00.000Z',
      lastUsedAt: null,
    });
    stdoutEvents = [];
    const writeSync = fs.writeSync;
    vi.spyOn(fs, 'writeSync').mockImplementation(((
      fd: number,
      data: string,
      ...rest: unknown[]
    ) => {
      if (fd === process.stdout.fd) {
        stdoutEvents.push(...String(data).trim().split('\n'));
        return String(data).length;
      }
      return (writeSync as (...args: unknown[]) => number)(fd, data, ...rest);
    }) as typeof fs.writeSync);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.stdin.isTTY = originalTerminal.stdin;
    process.stdout.isTTY = originalTerminal.stdout;
    process.chdir(originalCwd);
    vi.unstubAllEnvs();
    fs.rmSync(appDirectory, { recursive: true, force: true });
  });

  it('resolves prompted answers and the equivalent flags to the same setup', async () => {
    vi.mocked(logging.promptConfirm).mockImplementation(
      async ({ message }) =>
        !message.includes('recommended General Translation defaults')
    );
    vi.mocked(logging.promptLocale).mockResolvedValue('en');
    vi.mocked(logging.promptLocaleList).mockResolvedValue(['fr', 'de']);
    vi.mocked(logging.promptSelect)
      .mockResolvedValueOnce('local')
      .mockResolvedValueOnce(projects[1]);
    vi.mocked(logging.promptText).mockResolvedValue('public/i18n');
    vi.mocked(logging.promptMultiSelect).mockResolvedValue(['md']);
    vi.mocked(logging.promptGlobPatterns).mockResolvedValue(
      'docs/[locale]/*.md'
    );

    await run('init');
    const prompted = {
      config: readConfig(),
      env: fs.readFileSync(file('.env.local'), 'utf8'),
      loader: fs.existsSync(file('loadTranslations.js')),
    };

    useFreshApp();
    for (const prompt of prompts) prompt.mockClear();
    setTerminal(false);
    await run(
      'configure',
      '--default-locale',
      'en',
      '--locales',
      'fr',
      'de',
      '--storage',
      'local',
      '--translations-dir',
      'public/i18n',
      '--file-patterns',
      'md=docs/[locale]/*.md',
      '--dev-credentials',
      '--project-id',
      'p2'
    );

    for (const prompt of prompts) expect(prompt).not.toHaveBeenCalled();
    expect({
      config: readConfig(),
      env: fs.readFileSync(file('.env.local'), 'utf8'),
      loader: fs.existsSync(file('loadTranslations.js')),
    }).toEqual(prompted);
    expect(prompted.config).toMatchObject({
      defaultLocale: 'en',
      locales: ['fr', 'de'],
      files: {
        md: { include: ['docs/[locale]/*.md'] },
        gt: { output: path.join('public/i18n', '[locale].json') },
      },
    });
    expect(prompted.env).toBe(`GT_PROJECT_ID=p2\nGT_API_KEY=${SECRET_KEY}\n`);
  });

  it.each([
    ['with --no-interactive in a terminal', true, ['--no-interactive']],
    ['with --json in a terminal', true, ['--json']],
    ['without a terminal', false, []],
  ])(
    'never prompts %s and lists missing options before any change',
    async (_case, isTTY, args) => {
      setTerminal(isTTY);

      await expect(runAsGiven('init', ...args)).rejects.toThrow(
        /Setup needs these options: --default-locale, --locales, --storage, --file-formats\./
      );

      for (const prompt of prompts) expect(prompt).not.toHaveBeenCalled();
      expect(hasLogin).not.toHaveBeenCalled();
      expect(fs.readdirSync(appDirectory)).toEqual(['package.json']);
    }
  );

  it('leaves the loader and config unchanged when a later prompt is cancelled', async () => {
    fs.writeFileSync(
      file('gt.config.json'),
      JSON.stringify({
        defaultLocale: 'en',
        locales: ['fr'],
        files: { gt: { output: 'public/old/[locale].json' } },
      })
    );
    await createLoadTranslationsFile({
      appDirectory,
      translationsDir: 'public/old',
      defaultLocale: 'en',
      locales: ['fr'],
    });
    const loader = fs.readFileSync(file('loadTranslations.js'), 'utf8');
    const config = fs.readFileSync(file('gt.config.json'), 'utf8');
    vi.mocked(logging.promptMultiSelect).mockRejectedValue(
      new Error('cancelled')
    );

    await expect(
      run('configure', '--translations-dir', 'public/new')
    ).rejects.toThrow('cancelled');

    expect(logging.promptMultiSelect).toHaveBeenCalledOnce();
    expect(fs.readFileSync(file('loadTranslations.js'), 'utf8')).toBe(loader);
    expect(fs.readFileSync(file('gt.config.json'), 'utf8')).toBe(config);
  });

  it('keeps configured values under --defaults and lets flags replace them', async () => {
    fs.writeFileSync(
      file('gt.config.json'),
      JSON.stringify({
        defaultLocale: 'en',
        locales: ['fr', 'de'],
        custom: { keep: true },
        files: { json: { include: ['a/[locale].json'], exclude: ['x'] } },
      })
    );
    const common = ['--no-interactive', '--no-dev-credentials'];

    await run('configure', ...common, '--defaults');
    expect(readConfig()).toMatchObject({
      defaultLocale: 'en',
      locales: ['fr', 'de'],
      custom: { keep: true },
      files: {
        json: { include: ['a/[locale].json'], exclude: ['x'] },
        gt: { output: path.join('public/_gt', '[locale].json') },
      },
    });

    await run(
      'configure',
      ...common,
      '--locales',
      'ja',
      '--file-patterns',
      'json=b/[locale].json'
    );
    expect(readConfig()).toMatchObject({
      locales: ['ja'],
      custom: { keep: true },
      files: { json: { include: ['b/[locale].json'], exclude: ['x'] } },
    });
  });

  const localOutput = path.join('public/_gt', '[locale].json');
  it.each([
    [
      'keeps configured CDN storage under --defaults',
      { publish: true },
      [],
      undefined,
    ],
    [
      'overrides global publishing only for explicit local storage',
      { publish: true },
      ['--storage', 'local'],
      { output: localOutput, publish: false },
    ],
    [
      'respects an inline opt-out over global publishing',
      { publish: true, files: { gt: { publish: false } } },
      [],
      { output: localOutput, publish: false },
    ],
    [
      'selects CDN storage explicitly',
      {},
      ['--storage', 'cdn'],
      { publish: true },
    ],
  ] as const)('%s', async (_case, existing, args, gt) => {
    fs.writeFileSync(
      file('gt.config.json'),
      JSON.stringify({ defaultLocale: 'en', locales: ['fr'], ...existing })
    );

    await run(
      'configure',
      '--defaults',
      '--no-interactive',
      '--no-dev-credentials',
      ...args
    );

    const config = readConfig();
    expect(config.publish).toBe(
      'publish' in existing ? existing.publish : undefined
    );
    expect(config.files?.gt).toEqual(gt);
  });

  async function setup(command: string, ...args: string[]) {
    const actual = await vi.importActual<
      typeof import('../../setup/detectFramework.js')
    >('../../setup/detectFramework.js');
    vi.mocked(detectFramework).mockImplementation(actual.detectFramework);
    const program = new Command();
    main(program);
    await program.parseAsync(
      [
        '--skip-version-check',
        command,
        '--json',
        '--defaults',
        '--default-locale',
        'en',
        '--locales',
        'fr',
        '--no-dev-credentials',
        ...args,
      ],
      { from: 'user' }
    );
    return events().at(-1);
  }

  it.each(['gt-node', 'gt-i18n'])(
    'init --no-react-setup leaves Vite source untouched with only %s',
    async (runtime) => {
      useFreshApp({
        dependencies: { [runtime]: '*' },
        devDependencies: { gt: '*', vite: '*' },
      });
      fs.mkdirSync(file('src'));
      expect(await setup('init', '--no-react-setup')).toMatchObject({
        outcome: 'success',
      });
      expect(fs.readdirSync(file('src'))).toEqual([]);
      expect(readConfig().framework).toBeUndefined();

      const loader = 'export default () => ({});';
      fs.writeFileSync(file('src/loadTranslations.ts'), loader);
      expect(
        await setup('init', '--no-react-setup', '--translations-dir', 'src/new')
      ).toMatchObject({
        outcome: 'needs_human_action',
        actions: [expect.stringMatching(/src\/loadTranslations\.ts.*src\/new/)],
      });
      expect(fs.readdirSync(file('src'))).toEqual(['loadTranslations.ts']);
      expect(fs.readFileSync(file('src/loadTranslations.ts'), 'utf8')).toBe(
        loader
      );
    }
  );

  describe.each([
    ['gt-vue', 'vue', 'gtVue'],
    ['gt-svelte', 'svelte', 'gtSvelte'],
  ] as const)('%s Vite setup', (runtime, frontend, plugin) => {
    beforeEach(() => {
      useFreshApp({
        dependencies: { [runtime]: '*', vite: '*' },
        devDependencies: { gt: '*' },
      });
    });

    it.each(['init', 'configure'])(
      'stops %s before React setup when the frontend SDK is missing',
      async (command) => {
        useFreshApp({
          dependencies: { [frontend]: '*' },
          devDependencies: { vite: '*' },
        });
        fs.writeFileSync(
          file('index.html'),
          '<script type="module" src="/src/main.ts"></script>'
        );
        await expect(
          setup(command, '--storage', 'local', '--package-manager', 'npm')
        ).rejects.toThrow(`Install ${runtime}`);
        expect(events().at(-1)).toMatchObject({
          outcome: 'failed',
          completedSteps: [],
        });
        expect(installPackage).not.toHaveBeenCalled();
        expect(fs.readdirSync(appDirectory).sort()).toEqual([
          'index.html',
          'package.json',
        ]);
      }
    );

    it.each(['init', 'configure'])(
      'reports the chosen loader path in %s JSON',
      async (command) => {
        expect(
          await setup(command, '--translations-dir', 'src/locales')
        ).toMatchObject({
          outcome: 'success',
          nextSteps: [
            expect.stringMatching(
              /loadTranslations.*initializeGT\(\).*initializeGTSPA\(\).*src\/locales/
            ),
          ],
        });
        expect(fs.existsSync(file('src'))).toBe(false);
      }
    );

    it('keeps the cache opt-out and reports both unmet CDN prerequisites before removing a loader', async () => {
      fs.writeFileSync(
        file('gt.config.json'),
        JSON.stringify({
          cacheUrl: null,
          files: { gt: { output: 'src/locales/[locale].json' } },
        })
      );
      const first = await setup('configure', '--storage', 'cdn');
      expect(readConfig().cacheUrl).toBeNull();
      expect(await setup('init', '--project-id', 'project')).toMatchObject({
        outcome: 'needs_human_action',
        actions: [expect.stringContaining('cacheUrl')],
      });
      const config = readConfig();
      delete config.cacheUrl;
      fs.writeFileSync(file('gt.config.json'), JSON.stringify(config));
      expect(await setup('configure')).toMatchObject({ outcome: 'success' });
      expect(readConfig().files.gt).toEqual({ publish: true });
      expect(first).toMatchObject({
        outcome: 'needs_human_action',
        actions: [
          expect.stringContaining('cacheUrl'),
          expect.stringContaining('--project-id'),
          expect.stringMatching(
            /Once .*remove .*loadTranslations.*initializeGT\(\).*initializeGTSPA\(\)/
          ),
        ],
      });
    });

    it('includes the loader step before retrying CDN setup with a project ID', async () => {
      await setup('configure', '--storage', 'local');
      const first = await setup('configure', '--storage', 'cdn');
      expect(await setup('configure', '--project-id', 'project')).toMatchObject(
        {
          outcome: 'success',
        }
      );
      expect(first.actions).toEqual([
        expect.stringContaining('--project-id'),
        expect.stringContaining('loadTranslations'),
      ]);
    });

    it('reports a missing CDN project without provisioning credentials', async () => {
      expect(await setup('init', '--storage', 'cdn')).toMatchObject({
        outcome: 'needs_human_action',
        actions: [expect.stringContaining('--project-id')],
      });
      expect(api.createProjectApiKey).not.toHaveBeenCalled();
    });

    it.each([false, true])(
      'checks the frontend plugin with only an environment project ID (gt-node: %s)',
      async (withNode) => {
        if (withNode) {
          useFreshApp({
            dependencies: { 'gt-node': '*', [runtime]: '*' },
            devDependencies: { vite: '*', gt: '*' },
          });
        }
        vi.stubEnv('GT_PROJECT_ID', 'project');
        const config = file('vite.config.ts');
        const original =
          "import { defineConfig } from 'vite';\nexport default defineConfig({ plugins: [] });";
        fs.writeFileSync(config, original);
        expect(await setup('init', '--storage', 'cdn')).toMatchObject({
          outcome: 'needs_human_action',
          actions: [expect.stringContaining(`${plugin}()`)],
        });
        expect(fs.readFileSync(config, 'utf8')).toBe(original);
        expect(readConfig().projectId).toBeUndefined();
        const installed = `import { ${plugin} } from '${runtime}/vite';\n${original.replace('[]', `[${plugin}()]`)}`;
        fs.writeFileSync(config, installed);
        expect(await setup('configure')).toMatchObject({ outcome: 'success' });
        const local = await setup(
          'configure',
          '--storage',
          'local',
          '--translations-dir',
          'src/locales'
        );
        expect(local.nextSteps).toEqual([
          expect.stringContaining('loadTranslations'),
        ]);
        expect(JSON.stringify(events())).not.toMatch(/react/i);
        expect(fs.existsSync(file('src'))).toBe(false);
        expect(fs.readFileSync(config, 'utf8')).toBe(installed);
        expect(api.createProjectApiKey).not.toHaveBeenCalled();
      }
    );

    it('reports a changed directory without editing the app loader', async () => {
      const loader =
        'export default (locale) => import(`./locales/${locale}.json`);';
      fs.mkdirSync(file('src'));
      fs.writeFileSync(file('src/loadTranslations.ts'), loader);
      await setup('configure', '--translations-dir', 'src/locales');
      expect(
        await setup('configure', '--translations-dir', 'src/new')
      ).toMatchObject({
        outcome: 'needs_human_action',
        actions: [expect.stringMatching(/src\/loadTranslations\.ts.*src\/new/)],
      });
      expect(fs.readFileSync(file('src/loadTranslations.ts'), 'utf8')).toBe(
        loader
      );
      expect(await setup('configure')).toMatchObject({ outcome: 'success' });
    });
  });

  it('propagates a framework override to the config, storage and runtime env names', async () => {
    vi.mocked(detectFramework).mockResolvedValue({
      name: 'vite',
      type: 'react',
    });

    await run(
      'init',
      '--no-interactive',
      '--defaults',
      '--react-setup',
      '--framework',
      'next-pages',
      '--locales',
      'fr',
      '--dev-credentials',
      '--project-id',
      'p1'
    );

    expect(readConfig()).toMatchObject({
      framework: 'next-pages',
      files: { gt: { output: path.join('public/_gt', '[locale].json') } },
    });
    expect(fs.readFileSync(file('.env.local'), 'utf8')).toBe(
      `GT_PROJECT_ID=p1\nGT_API_KEY=${SECRET_KEY}\n`
    );
    expect(installPackage).not.toHaveBeenCalled();
    // The Pages Router is left to its quickstart, so there are no next steps.
    expect(logger.endCommand).toHaveBeenCalledTimes(1);
    expect(logger.endCommand).not.toHaveBeenCalledWith(
      expect.stringContaining('Next steps:')
    );
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining(
        'https://generaltranslation.com/docs/react/nextjs-pages-router-quickstart'
      )
    );
  });

  it('lists the provider first when setup does not add it to the app', async () => {
    vi.mocked(detectFramework).mockResolvedValue({
      name: 'vite',
      type: 'react',
    });

    await run(
      'init',
      '--no-interactive',
      '--defaults',
      '--react-setup',
      '--framework',
      'react',
      '--locales',
      'fr',
      '--no-dev-credentials'
    );

    expect(installPackage).not.toHaveBeenCalled();
    expect(logger.endCommand).toHaveBeenCalledTimes(1);
    expect(logger.endCommand).toHaveBeenCalledWith(
      expect.stringContaining(
        '\nNext steps:\n1. Add <GTProvider> from gt-react to the root of your app'
      )
    );
  });

  it('detects the declared package manager without prompting before the first install', async () => {
    useFreshApp({
      name: 'example-app',
      packageManager: 'pnpm@10.20.0',
      dependencies: { 'gt-react': '*' },
    });

    await run(
      'init',
      '--json',
      '--defaults',
      '--locales',
      'fr',
      '--no-dev-credentials'
    );

    expect(installPackage).toHaveBeenCalledWith(
      'gt',
      expect.objectContaining({ id: 'pnpm' }),
      true
    );
    for (const prompt of prompts) expect(prompt).not.toHaveBeenCalled();
    expect(events().at(-1)).toMatchObject({ outcome: 'success' });
  });

  describe('React Router', () => {
    beforeEach(() => {
      useFreshApp({
        name: 'example-app',
        packageManager: 'pnpm@10.20.0',
        dependencies: { 'react-router': '*', react: '*' },
        devDependencies: { '@react-router/dev': '*', vite: '*' },
      });
      installGTReact();
      vi.mocked(detectFramework).mockResolvedValue({
        name: 'react-router',
        type: 'react',
      });
      fs.writeFileSync(
        file('vite.config.ts'),
        "import { reactRouter } from '@react-router/dev/vite'\nimport { defineConfig } from 'vite'\n\nexport default defineConfig({\n  plugins: [reactRouter()],\n})\n"
      );
      fs.mkdirSync(file('app'), { recursive: true });
      fs.writeFileSync(
        file('app/root.tsx'),
        `import { Scripts } from 'react-router'

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
`
      );
    });

    it.each([['configure'], ['init', '--no-react-setup']])(
      'reports the complete CDN initializer when switching storage with %s',
      async (...command) => {
        const packageJson = JSON.parse(
          fs.readFileSync(file('package.json'), 'utf8')
        );
        packageJson.dependencies['gt-react'] = '^12.0.0';
        packageJson.devDependencies.gt = '*';
        fs.writeFileSync(file('package.json'), JSON.stringify(packageJson));

        await run(
          'init',
          '--json',
          '--defaults',
          '--locales',
          'fr',
          '--live-translations',
          '--project-id',
          'p1'
        );
        const root = fs.readFileSync(file('app/root.tsx'), 'utf8');
        const loader = fs.readFileSync(file('app/loadTranslations.ts'), 'utf8');
        expect(readConfig().projectId).toBeUndefined();
        expect(fs.readFileSync(file('.env.local'), 'utf8')).toContain(
          'GT_PROJECT_ID=p1'
        );
        vi.mocked(logger.warn).mockClear();
        vi.stubEnv('GT_PROJECT_ID', 'p1');

        await run(
          ...command,
          '--json',
          '--defaults',
          '--storage',
          'cdn',
          '--no-dev-credentials'
        );

        expect(readConfig().files.gt).toEqual({ publish: true });
        expect(readConfig().projectId).toBeUndefined();
        expect(fs.readFileSync(file('app/root.tsx'), 'utf8')).toBe(root);
        expect(fs.readFileSync(file('app/loadTranslations.ts'), 'utf8')).toBe(
          loader
        );
        expect(logger.warn).toHaveBeenCalledWith(
          expect.stringContaining(
            'initializeGT(gtConfig) and remove the loadTranslations import'
          )
        );
      }
    );

    // The root never received the loader, so configure has nothing to report.
    it('reports nothing when configure moves a CDN root back to the CDN', async () => {
      const packageJson = JSON.parse(
        fs.readFileSync(file('package.json'), 'utf8')
      );
      packageJson.dependencies['gt-react'] = '^12.0.0';
      packageJson.devDependencies.gt = '*';
      fs.writeFileSync(file('package.json'), JSON.stringify(packageJson));
      const options = ['--json', '--defaults', '--no-dev-credentials'];
      await run('init', ...options, '--locales', 'fr', '--storage', 'cdn');
      await run('configure', ...options, '--storage', 'local');
      vi.mocked(logger.warn).mockClear();

      await run('configure', ...options, '--storage', 'cdn');

      expect(logger.warn).not.toHaveBeenCalledWith(
        expect.stringContaining('may still receive the local loader')
      );
    });

    it('configures the app and installs gt-react under --defaults', async () => {
      await run(
        'init',
        '--json',
        '--defaults',
        '--locales',
        'es',
        'fr',
        '--no-live-translations'
      );

      for (const prompt of prompts) expect(prompt).not.toHaveBeenCalled();
      expect(vi.mocked(installPackage).mock.calls).toEqual([
        ['gt-react', expect.objectContaining({ id: 'pnpm' }), false],
        ['gt', expect.objectContaining({ id: 'pnpm' }), true],
      ]);
      expect(readConfig()).toMatchObject({
        framework: 'react-router',
        locales: ['es', 'fr'],
        files: { gt: { output: path.join('app/_gt', '[locale].json') } },
      });
      expect(fs.existsSync(file('loadTranslations.js'))).toBe(false);
      expect(fs.readFileSync(file('app/root.tsx'), 'utf8')).toContain(
        'initializeGT({ ...gtConfig, loadTranslations })'
      );
      expect(fs.readFileSync(file('vite.config.ts'), 'utf8')).toContain(
        'plugins: [reactRouter(), gtReact()]'
      );
      expect(fs.readFileSync(file('app/_gt/es.json'), 'utf8')).toBe('{}\n');
      expect(events().at(-1)).toMatchObject({
        outcome: 'success',
        completedSteps: [
          'installed gt-react',
          'created gt.config.json',
          'configured vite.config.ts',
          'created app/loadTranslations.ts',
          'configured app/root.tsx',
          'installed gt',
        ],
      });
      const nextSteps = [
        'Wrap the text you want translated in <T>, or translate strings with useGT(); both come from gt-react (see https://generaltranslation.com/docs/react/react-router-quickstart)',
        'Add <LocaleSelector /> from gt-react so visitors can switch language',
        'Run `npx gt translate` to translate your content into es, fr and save them to ./app/_gt',
        'Start your dev server and switch language',
      ];
      expect(events().at(-1)?.nextSteps).toEqual(nextSteps);
      // One Done!, at the end, followed by the same numbered steps.
      expect(logger.endCommand).toHaveBeenCalledTimes(1);
      expect(logger.endCommand).toHaveBeenCalledWith(
        expect.stringMatching(
          /^Done! Setup did not mark any content for translation/
        )
      );
      expect(vi.mocked(logger.endCommand).mock.calls[0][0]).toContain(
        `\nNext steps:\n${nextSteps.map((step, i) => `${i + 1}. ${step}`).join('\n')}`
      );
    });
  });

  describe('TanStack Start', () => {
    beforeEach(() => {
      useFreshApp({
        name: 'example-app',
        packageManager: 'pnpm@10.20.0',
        scripts: { dev: 'vite dev' },
        dependencies: { '@tanstack/react-start': '*', react: '*' },
        devDependencies: { vite: '*' },
      });
      vi.mocked(detectFramework).mockResolvedValue({
        name: 'tanstack-start',
        type: 'react',
      });
      fs.mkdirSync(file('src'), { recursive: true });
      fs.writeFileSync(
        file('vite.config.ts'),
        "import { defineConfig } from 'vite'\n\nexport default defineConfig({\n  plugins: [],\n})\n"
      );
      fs.writeFileSync(
        file('src/router.tsx'),
        "import { createRouter } from '@tanstack/react-router'\n\nexport function getRouter() {\n  const router = createRouter({ routeTree })\n  return router\n}\n"
      );
    });

    it('configures the app and installs gt-tanstack-start under --defaults', async () => {
      await run(
        'init',
        '--json',
        '--defaults',
        '--locales',
        'es',
        'fr',
        '--no-live-translations'
      );

      for (const prompt of prompts) expect(prompt).not.toHaveBeenCalled();
      expect(vi.mocked(installPackage).mock.calls).toEqual([
        ['gt-tanstack-start', expect.objectContaining({ id: 'pnpm' }), false],
        ['gt', expect.objectContaining({ id: 'pnpm' }), true],
      ]);
      expect(readConfig()).toMatchObject({
        framework: 'tanstack-start',
        locales: ['es', 'fr'],
        files: { gt: { output: path.join('src/_gt', '[locale].json') } },
      });
      expect(fs.existsSync(file('loadTranslations.js'))).toBe(false);
      expect(fs.readFileSync(file('src/router.tsx'), 'utf8')).toContain(
        '  setupRouterGTIntegration({ router })\n  return router'
      );
      expect(fs.readFileSync(file('vite.config.ts'), 'utf8')).toContain(
        'plugins: [gtTanstackStart()]'
      );
      expect(fs.existsSync(file('src/loadTranslations.ts'))).toBe(false);
      expect(fs.existsSync(file('src/start.ts'))).toBe(false);
      expect(fs.readFileSync(file('src/_gt/es.json'), 'utf8')).toBe('{}\n');
      expect(events().at(-1)).toMatchObject({
        outcome: 'success',
        completedSteps: [
          'installed gt-tanstack-start',
          'created gt.config.json',
          'configured vite.config.ts',
          'configured src/router.tsx',
          'installed gt',
        ],
      });
      expect(events().at(-1)?.nextSteps).toEqual([
        'Wrap the text you want translated in <T>, or translate strings with useGT(); both come from gt-tanstack-start (see https://generaltranslation.com/docs/react/tanstack-start/setup)',
        'Add <LocaleSelector /> from gt-tanstack-start so visitors can switch language',
        'Run `npx gt translate` to translate your content into es, fr and save them to ./src/_gt',
        'Start the dev server with `pnpm dev` and switch language',
      ]);
      expect(logger.endCommand).toHaveBeenCalledTimes(1);
      expect(logger.endCommand).toHaveBeenCalledWith(
        expect.stringContaining(
          'https://generaltranslation.com/docs/react/tanstack-start/setup'
        )
      );
    });

    it('writes runtime credentials for live translations', async () => {
      await run(
        'init',
        '--json',
        '--defaults',
        '--locales',
        'fr',
        '--live-translations',
        '--project-id',
        'p1'
      );

      expect(fs.readFileSync(file('.env.local'), 'utf8')).toBe(
        `GT_PROJECT_ID=p1\nGT_API_KEY=${SECRET_KEY}\n`
      );
      expect(events().at(-1)).toMatchObject({ outcome: 'success' });
    });

    // The Vite plugin loads translations with an existing loader over the CDN.
    it('names a leftover loader after configure switches to the CDN', async () => {
      await run(
        'init',
        '--json',
        '--defaults',
        '--locales',
        'fr',
        '--no-live-translations'
      );
      fs.writeFileSync(
        file('src/loadTranslations.ts'),
        'export default async () => ({});\n'
      );
      // installPackage is mocked, so record the runtime init installed.
      const packageJson = JSON.parse(
        fs.readFileSync(file('package.json'), 'utf8')
      );
      packageJson.dependencies['gt-tanstack-start'] = '*';
      fs.writeFileSync(file('package.json'), JSON.stringify(packageJson));
      stdoutEvents = [];

      await run(
        'configure',
        '--json',
        '--defaults',
        '--no-dev-credentials',
        '--project-id',
        'p1',
        '--storage',
        'cdn'
      );

      expect(readConfig().files.gt).toEqual({ publish: true });
      expect(events().at(-1)).toMatchObject({
        outcome: 'needs_human_action',
        actions: [
          'Delete src/loadTranslations.ts so translations load from the CDN',
        ],
      });
    });

    it('names a leftover loader when configure keeps CDN storage', async () => {
      await run(
        'init',
        '--json',
        '--defaults',
        '--locales',
        'fr',
        '--no-live-translations'
      );
      const packageJson = JSON.parse(
        fs.readFileSync(file('package.json'), 'utf8')
      );
      packageJson.dependencies['gt-tanstack-start'] = '*';
      fs.writeFileSync(file('package.json'), JSON.stringify(packageJson));
      const configureCdn = [
        'configure',
        '--json',
        '--defaults',
        '--no-dev-credentials',
        '--project-id',
        'p1',
        '--storage',
        'cdn',
      ];
      await run(...configureCdn);
      expect(readConfig().files.gt).toEqual({ publish: true });
      fs.writeFileSync(
        file('src/loadTranslations.ts'),
        'export default async () => ({});\n'
      );
      stdoutEvents = [];

      await run(...configureCdn);

      expect(events().at(-1)).toMatchObject({
        outcome: 'needs_human_action',
        actions: [
          'Delete src/loadTranslations.ts so translations load from the CDN',
        ],
      });
    });

    it('stops before any change when the Vite config is missing', async () => {
      fs.rmSync(file('vite.config.ts'));

      await expect(
        run(
          'init',
          '--json',
          '--defaults',
          '--locales',
          'fr',
          '--no-live-translations'
        )
      ).rejects.toThrow('vite.config.ts was not found');

      expect(events().at(-1)).toMatchObject({
        outcome: 'failed',
        completedSteps: [],
      });
      expect(installPackage).not.toHaveBeenCalled();
      expect(fs.existsSync(file('gt.config.json'))).toBe(false);
      expect(fs.readFileSync(file('src/router.tsx'), 'utf8')).not.toContain(
        'setupRouterGTIntegration'
      );
    });
  });

  describe('Next.js Pages Router', () => {
    const QUICKSTART_URL =
      'https://generaltranslation.com/docs/react/nextjs-pages-router-quickstart';
    const nextConfig = 'export default {};\n';
    const appPage =
      'export default function App({ Component, pageProps }) {\n  return <Component {...pageProps} />;\n}\n';

    beforeEach(() => {
      useFreshApp({
        name: 'example-app',
        packageManager: 'npm@11.6.2',
        dependencies: { next: '*', react: '*' },
      });
      fs.writeFileSync(file('next.config.ts'), nextConfig);
      fs.mkdirSync(file('src/pages'), { recursive: true });
      fs.writeFileSync(file('src/pages/_app.tsx'), appPage);
    });

    const expectAppUnchanged = () => {
      expect(fs.readFileSync(file('next.config.ts'), 'utf8')).toBe(nextConfig);
      expect(fs.readFileSync(file('src/pages/_app.tsx'), 'utf8')).toBe(appPage);
    };

    it('leaves the app to the quickstart and saves the default locale under --defaults', async () => {
      vi.mocked(detectFramework).mockResolvedValue({
        name: 'next-pages',
        type: 'react',
      });

      await run(
        'init',
        '--json',
        '--no-locadex',
        '--defaults',
        '--locales',
        'fr',
        'es',
        '--no-dev-credentials'
      );

      for (const prompt of prompts) expect(prompt).not.toHaveBeenCalled();
      // Only the CLI is installed; no gt-react and no unwired gt-next.
      expect(vi.mocked(installPackage).mock.calls).toEqual([
        ['gt', expect.objectContaining({ id: 'npm' }), true],
      ]);
      expect(readConfig()).toMatchObject({
        defaultLocale: 'en',
        framework: 'next-pages',
        locales: ['en', 'fr', 'es'],
        files: { gt: { output: 'public/_gt/[locale].json' } },
      });
      expectAppUnchanged();
      // The quickstart's local loader for gt-next is still prepared.
      expect(fs.existsSync(file('src/loadTranslations.js'))).toBe(true);
      expect(logger.endCommand).not.toHaveBeenCalledWith(
        expect.stringContaining('Since this wizard is experimental')
      );
      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining(QUICKSTART_URL)
      );
      expect(events().at(-1)).toMatchObject({
        outcome: 'needs_human_action',
        actions: [expect.stringContaining(QUICKSTART_URL)],
        completedSteps: [
          'created loadTranslations.js',
          'created gt.config.json',
          'installed gt',
        ],
      });
    });

    it('stops the app setup when Pages Router is chosen in the prompt', async () => {
      useFreshApp({
        name: 'example-app',
        dependencies: { next: '*', react: '*' },
        devDependencies: { gt: '*' },
      });
      fs.writeFileSync(file('next.config.ts'), nextConfig);
      fs.mkdirSync(file('src/pages'), { recursive: true });
      fs.writeFileSync(file('src/pages/_app.tsx'), appPage);
      vi.mocked(detectFramework).mockResolvedValue({
        name: 'next-app',
        type: 'react',
      });
      vi.mocked(logging.promptConfirm).mockImplementation(
        async ({ message }) =>
          !message.includes('recommended General Translation defaults')
      );
      vi.mocked(logging.promptSelect).mockResolvedValueOnce('next-pages');

      await run(
        'init',
        '--no-locadex',
        '--default-locale',
        'en',
        '--locales',
        'fr',
        '--storage',
        'cdn',
        '--file-formats',
        'none',
        '--no-dev-credentials'
      );

      expect(logging.promptSelect).toHaveBeenCalledTimes(1);
      expect(logging.promptSelect).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Which framework are you using?' })
      );
      expect(installPackage).not.toHaveBeenCalled();
      expect(readConfig()).toMatchObject({
        framework: 'next-pages',
        locales: ['en', 'fr'],
      });
      expectAppUnchanged();
      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining(QUICKSTART_URL)
      );
    });

    it('does not offer gt-react when Pages Router is detected', async () => {
      vi.mocked(detectFramework).mockResolvedValue({
        name: 'next-pages',
        type: 'react',
      });
      vi.mocked(logging.promptConfirm).mockResolvedValue(true);

      await run(
        'init',
        '--no-locadex',
        '--locales',
        'fr',
        '--no-dev-credentials'
      );

      const confirmMessages = vi
        .mocked(logging.promptConfirm)
        .mock.calls.map(([{ message }]) => String(message));
      expect(confirmMessages.join('\n')).not.toContain('gt-react');
      expect(confirmMessages[0]).toContain(
        'Next.js Pages Router, no app changes'
      );
      expect(vi.mocked(installPackage).mock.calls).toEqual([
        ['gt', expect.objectContaining({ id: 'npm' }), true],
      ]);
      expectAppUnchanged();
    });
  });

  describe('React Native', () => {
    const expoPackageJson = {
      name: 'example-app',
      dependencies: {
        expo: '*',
        'expo-router': '*',
        react: '*',
        'react-native': '*',
      },
    };

    beforeEach(() => {
      useFreshApp(expoPackageJson);
      vi.mocked(detectFramework).mockResolvedValue({
        name: 'react-native',
        type: 'react-native',
      });
    });

    it.each([
      ['with --defaults', ['--defaults']],
      ['with a --framework override', ['--defaults', '--framework', 'react']],
      ['with a configured React framework', ['--defaults']],
    ])(
      'stops %s before any change and links the React Native quickstart',
      async (caseName, args) => {
        const configContents = JSON.stringify({ framework: 'react' });
        if (caseName === 'with a configured React framework') {
          fs.writeFileSync(file('gt.config.json'), configContents);
        }
        const before = fs.readdirSync(appDirectory).sort();

        await expect(
          run(
            'init',
            ...args,
            '--locales',
            'fr',
            'es',
            '--no-dev-credentials',
            '--no-interactive'
          )
        ).rejects.toThrow(
          'The setup wizard cannot set up React Native or Expo apps yet'
        );

        expect(logging.logErrorAndExit).toHaveBeenCalledWith(
          expect.stringMatching(
            /Nothing was changed[\s\S]*https:\/\/generaltranslation\.com\/docs\/react\/react-native-quickstart/
          )
        );
        for (const prompt of prompts) expect(prompt).not.toHaveBeenCalled();
        expect(installPackage).not.toHaveBeenCalled();
        expect(fs.readdirSync(appDirectory).sort()).toEqual(before);
        expect(
          JSON.parse(fs.readFileSync(file('package.json'), 'utf8'))
        ).toEqual(expoPackageJson);
        if (caseName === 'with a configured React framework') {
          expect(fs.readFileSync(file('gt.config.json'), 'utf8')).toBe(
            configContents
          );
        }
      }
    );
  });

  it('writes and reuses App Router GT_PROJECT_ID and GT_API_KEY credentials', async () => {
    vi.mocked(detectFramework).mockResolvedValue({
      name: 'next-app',
      type: 'react',
    });
    const args = [
      'init',
      '--json',
      '--defaults',
      '--no-react-setup',
      '--locales',
      'fr',
      '--dev-credentials',
    ];

    await run(...args, '--project-id', 'p1');

    // No NEXT_PUBLIC_ key; gt-next exposes these to the client in dev only.
    const envFile = `GT_PROJECT_ID=p1\nGT_API_KEY=${SECRET_KEY}\n`;
    expect(fs.readFileSync(file('.env.local'), 'utf8')).toBe(envFile);
    expect(api.createProjectApiKey).toHaveBeenCalledTimes(1);
    vi.stubEnv('GT_PROJECT_ID', 'p1');
    vi.stubEnv('GT_API_KEY', SECRET_KEY);
    vi.mocked(hasLogin).mockClear();

    await run(...args);

    expect(api.createProjectApiKey).toHaveBeenCalledTimes(1);
    expect(hasLogin).not.toHaveBeenCalled();
    expect(fs.readFileSync(file('.env.local'), 'utf8')).toBe(envFile);
    expect(events().at(-1)).toMatchObject({ outcome: 'success' });
  });

  // No adapter passes .env.local to Gatsby client code.
  it('tells a Gatsby app to pass the development credentials explicitly', async () => {
    vi.mocked(detectFramework).mockResolvedValue({
      name: 'gatsby',
      type: 'react',
    });

    await run(
      'init',
      '--json',
      '--defaults',
      '--no-react-setup',
      '--locales',
      'fr',
      '--dev-credentials',
      '--project-id',
      'p1'
    );

    expect(fs.readFileSync(file('.env.local'), 'utf8')).toBe(
      `GT_PROJECT_ID=p1\nGT_API_KEY=${SECRET_KEY}\n`
    );
    expect(events().at(-1)).toMatchObject({
      outcome: 'needs_human_action',
      actions: [
        expect.stringContaining('pass { projectId, apiKey } to your GT setup'),
      ],
    });
  });

  it('requires explicit consent and inputs for remote projects and keys', async () => {
    const base = ['init', '--no-interactive', '--defaults', '--locales', 'fr'];
    await expect(run(...base)).rejects.toThrow(
      'Setup needs these options: --dev-credentials'
    );
    await expect(run(...base, '--dev-credentials')).rejects.toThrow(
      '--project-id or --create-project'
    );
    await expect(
      run(...base, '--dev-credentials', '--create-project')
    ).rejects.toThrow('--project-name');

    vi.mocked(api.listOrgs).mockResolvedValue([
      { id: 'o1', name: 'Acme' },
      { id: 'o2', name: 'Beta' },
    ]);
    await expect(
      run(
        ...base,
        '--dev-credentials',
        '--create-project',
        '--project-name',
        'New App'
      )
    ).rejects.toThrow('Setup needs these options: --org-id');

    expect(api.listProjects).not.toHaveBeenCalled();
    expect(api.createProject).not.toHaveBeenCalled();
    expect(api.createProjectApiKey).not.toHaveBeenCalled();
    expect(fs.readdirSync(appDirectory)).toEqual(['package.json']);
  });

  it('signs in with a device code before changing files and reports JSON events', async () => {
    vi.mocked(hasLogin).mockResolvedValue(false);
    vi.mocked(login).mockImplementation(async (options) => {
      expect(fs.existsSync(file('gt.config.json'))).toBe(false);
      options?.onDeviceCode?.({
        userCode: 'ABCD-EFGH',
        verificationUri: 'https://auth.example/device',
      });
    });
    const stdoutWrite = vi.spyOn(process.stdout, 'write');

    await run(
      'init',
      '--json',
      '--defaults',
      '--locales',
      'fr',
      '--dev-credentials',
      '--project-id',
      'p1'
    );

    expect(login).toHaveBeenCalledWith(
      expect.objectContaining({ noBrowser: true })
    );
    expect(logger.setConsoleOutput).toHaveBeenCalledWith('stderr');
    expect(stdoutWrite).not.toHaveBeenCalled();
    expect(events()).toEqual([
      {
        type: 'authorization_required',
        userCode: 'ABCD-EFGH',
        verificationUri: 'https://auth.example/device',
      },
      {
        type: 'result',
        command: 'init',
        outcome: 'success',
        completedSteps: [
          'created loadTranslations.js',
          'created gt.config.json',
          'created a development key',
          'saved development credentials to .env.local',
        ],
      },
    ]);
    expect(stdoutEvents.join('\n')).not.toContain(SECRET_KEY);
  });

  it('hands off to Locadex without a browser or local changes', async () => {
    vi.mocked(detectFramework).mockResolvedValue({
      name: 'next-app',
      type: 'react',
    });

    await run('init', '--json', '--locadex');

    expect(open).not.toHaveBeenCalled();
    const [handoff, result] = events();
    expect(handoff).toMatchObject({ type: 'handoff', reason: 'locadex' });
    expect(handoff.url).toMatch(/\/api\/integrations\/github\/start$/);
    expect(result).toEqual({
      type: 'result',
      command: 'init',
      outcome: 'needs_human_action',
      completedSteps: [],
      url: handoff.url,
    });
    expect(fs.readdirSync(appDirectory)).toEqual(['package.json']);
  });

  it('exits nonzero with the completed steps when a later step fails', async () => {
    useFreshApp({ name: 'example-app', dependencies: { 'gt-react': '*' } });
    vi.stubEnv('GT_API_KEY', 'gtx-tooling-key');
    vi.stubEnv('GT_PROJECT_ID', 'p1');
    vi.mocked(installPackage).mockRejectedValue(new Error('network down'));

    await expect(
      run(
        'init',
        '--json',
        '--defaults',
        '--locales',
        'fr',
        '--package-manager',
        'npm'
      )
    ).rejects.toThrow(/Failed to install gt[\s\S]*network down/);

    expect(readConfig()).toMatchObject({ locales: ['fr'] });
    expect(events().at(-1)).toMatchObject({
      type: 'result',
      outcome: 'failed',
      completedSteps: ['created loadTranslations.js', 'created gt.config.json'],
      error: expect.stringContaining('Failed to install gt'),
    });
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('Setup stopped after these steps')
    );
  });

  it('reuses existing development credentials instead of minting another key', async () => {
    vi.stubEnv('GT_PROJECT_ID', 'p1');
    vi.stubEnv('GT_API_KEY', 'gtx-existing-dev-key');

    await run(
      'init',
      '--no-interactive',
      '--defaults',
      '--locales',
      'fr',
      '--dev-credentials'
    );

    expect(api.createProjectApiKey).not.toHaveBeenCalled();
    expect(fs.existsSync(file('.env.local'))).toBe(false);
  });

  it('stops on an invalid gt.config.json before changing anything', async () => {
    fs.writeFileSync(file('gt.config.json'), '{bad');

    await expect(
      run('configure', '--no-interactive', '--defaults')
    ).rejects.toThrow('gt.config.json is not a valid JSON config');

    expect(fs.readFileSync(file('gt.config.json'), 'utf8')).toBe('{bad');
    expect(fs.existsSync(file('loadTranslations.js'))).toBe(false);
  });

  describe('review regressions', () => {
    const local = ['--no-interactive', '--defaults'];
    const writeConfig = (config: Record<string, unknown>) =>
      fs.writeFileSync(file('gt.config.json'), JSON.stringify(config));

    it.each([
      ['gt.config.json', () => writeConfig({ projectId: 'p-old' })],
      ['the environment', () => vi.stubEnv('GT_PROJECT_ID', 'p-old')],
      [
        'the environment',
        () => {
          writeConfig({ projectId: '' });
          vi.stubEnv('GT_PROJECT_ID', 'p-old');
        },
      ],
    ])(
      'names %s as the source of a project ID that blocks --create-project',
      async (source, setUp) => {
        setUp();

        await expect(
          run(
            'init',
            ...local,
            '--locales',
            'fr',
            '--dev-credentials',
            '--create-project',
            '--project-name',
            'App'
          )
        ).rejects.toThrow(
          `--create-project cannot be combined with project p-old from ${source}; remove --create-project to keep using it, or remove the project ID from ${source} to create a new project`
        );
        expect(api.createProject).not.toHaveBeenCalled();
      }
    );

    it('creates a new project with the resolved default locale', async () => {
      vi.mocked(api.listOrgs).mockResolvedValue([{ id: 'o1', name: 'Acme' }]);
      vi.mocked(api.createProject).mockResolvedValue({
        id: 'p-new',
        name: 'App',
        orgId: 'o1',
        defaultLocale: 'es',
        currentLocales: [],
        autoApprove: false,
        cdnEnabled: false,
      });

      await run(
        'init',
        ...local,
        '--default-locale',
        'es',
        '--locales',
        'fr',
        '--dev-credentials',
        '--create-project',
        '--project-name',
        'App'
      );

      expect(api.createProject).toHaveBeenCalledWith('o1', {
        name: 'App',
        defaultLocale: 'es',
      });
      expect(readConfig()).toMatchObject({ defaultLocale: 'es' });
    });

    it.each([403, 500])(
      'reports a project creation failure (%s) without creating a key or claiming success',
      async (status) => {
        vi.mocked(api.listOrgs).mockResolvedValue([{ id: 'o1', name: 'Acme' }]);
        const details =
          status === 403
            ? 'Missing required permission: org:projects:create'
            : 'Service unavailable';
        vi.mocked(api.createProject).mockRejectedValueOnce(
          new ApiError(
            details,
            status,
            status === 403 ? ErrorCode.PERMISSION_MISSING : undefined
          )
        );

        await expect(
          run(
            'init',
            '--json',
            '--defaults',
            '--locales',
            'fr',
            '--dev-credentials',
            '--create-project',
            '--org-id',
            'o1',
            '--project-name',
            'App'
          )
        ).rejects.toThrow(
          status === 403 ? 'Ask an organization admin' : details
        );

        expect(events()).toContainEqual(
          expect.objectContaining({
            outcome: 'failed',
            error: expect.stringContaining(details),
          })
        );
        expect(api.createProject).toHaveBeenCalledTimes(1);
        expect(api.createProjectApiKey).not.toHaveBeenCalled();
        expect(fs.existsSync(file('.env.local'))).toBe(false);
      }
    );

    it('rejects an organization that is not accessible', async () => {
      vi.mocked(api.listOrgs).mockResolvedValue([{ id: 'o2', name: 'Other' }]);

      await expect(
        run(
          'init',
          ...local,
          '--locales',
          'fr',
          '--dev-credentials',
          '--create-project',
          '--org-id',
          'o1',
          '--project-name',
          'App'
        )
      ).rejects.toThrow('--org-id o1 is not an accessible organization');

      expect(api.createProject).not.toHaveBeenCalled();
      expect(api.createProjectApiKey).not.toHaveBeenCalled();
      expect(fs.readdirSync(appDirectory)).toEqual(['package.json']);
    });

    it('validates the resolved locales before any change', async () => {
      await expect(
        run(
          'configure',
          ...local,
          '--default-locale',
          'en',
          '--locales',
          'en-GB',
          '--no-dev-credentials'
        )
      ).rejects.toThrow(
        'defaultLocale "en" is broader than configured locale "en-GB"'
      );
      expect(fs.readdirSync(appDirectory)).toEqual(['package.json']);

      writeConfig({ defaultLocale: 'en', locales: ['not_a_locale'] });
      await run(
        'configure',
        ...local,
        '--locales',
        'fr',
        '--no-dev-credentials'
      );
      expect(readConfig().locales).toEqual(['fr']);
    });

    it('lets --project-id replace the configured project and its credentials', async () => {
      writeConfig({ projectId: 'p1', defaultLocale: 'en', locales: ['fr'] });

      await run(
        'configure',
        ...local,
        '--project-id',
        'p2',
        '--dev-credentials'
      );

      expect(api.createProjectApiKey).toHaveBeenCalledWith(
        'p2',
        expect.anything()
      );
      expect(readConfig().projectId).toBe('p2');
      expect(fs.readFileSync(file('.env.local'), 'utf8')).toContain(
        'GT_PROJECT_ID=p2\n'
      );
    });

    it('only reuses runtime credentials that belong to the selected project', async () => {
      vi.stubEnv('GT_PROJECT_ID', 'p1');
      vi.stubEnv('GT_API_KEY', 'gtx-p1-key');
      const args = [
        'configure',
        ...local,
        '--locales',
        'fr',
        '--project-id',
        'p2',
      ];

      await expect(run(...args, '--no-dev-credentials')).rejects.toThrow(
        'belong to project p1, not p2'
      );
      expect(fs.readdirSync(appDirectory)).toEqual(['package.json']);

      await run(...args, '--dev-credentials');
      expect(api.createProjectApiKey).toHaveBeenCalledWith(
        'p2',
        expect.anything()
      );
      expect(fs.readFileSync(file('.env.local'), 'utf8')).toBe(
        `GT_PROJECT_ID=p2\nGT_API_KEY=${SECRET_KEY}\n`
      );
    });

    it('resolves the framework from flag, then config, and saves it', async () => {
      vi.mocked(detectFramework).mockResolvedValue({
        name: 'vite',
        type: 'react',
      });
      writeConfig({ framework: 'vite', defaultLocale: 'en', locales: ['fr'] });
      const args = [
        'init',
        ...local,
        '--no-react-setup',
        '--no-dev-credentials',
      ];

      await run(...args, '--framework', 'next-pages');
      expect(readConfig()).toMatchObject({
        framework: 'next-pages',
        files: { gt: { output: path.join('public/_gt', '[locale].json') } },
      });

      // Reruns and configure keep the saved framework over detection.
      await run(...args);
      expect(readConfig().framework).toBe('next-pages');
      await run(
        'configure',
        ...local,
        '--dev-credentials',
        '--project-id',
        'p1'
      );
      expect(readConfig().framework).toBe('next-pages');
      expect(fs.readFileSync(file('.env.local'), 'utf8')).toContain(
        'GT_PROJECT_ID=p1\n'
      );
    });

    it('does not sign in for local-only setup without new credentials', async () => {
      vi.mocked(hasLogin).mockResolvedValue(false);

      await run(
        'configure',
        ...local,
        '--locales',
        'fr',
        '--no-dev-credentials'
      );

      expect(hasLogin).not.toHaveBeenCalled();
      expect(login).not.toHaveBeenCalled();
      expect(readConfig()).toMatchObject({ locales: ['fr'] });
    });

    it('rejects an unsafe multiline .env.local assignment before any change', async () => {
      const existing = 'GT_PROJECT_ID="first\nsecond"\n';
      fs.writeFileSync(file('.env.local'), existing);
      vi.mocked(hasLogin).mockResolvedValue(false);

      await expect(
        run(
          'init',
          ...local,
          '--locales',
          'fr',
          '--dev-credentials',
          '--project-id',
          'p1'
        )
      ).rejects.toThrow('Cannot safely update .env.local');

      expect(login).not.toHaveBeenCalled();
      expect(api.createProjectApiKey).not.toHaveBeenCalled();
      expect(fs.readFileSync(file('.env.local'), 'utf8')).toBe(existing);
      expect(fs.existsSync(file('gt.config.json'))).toBe(false);
    });

    it('fails honestly when the translations directory cannot be created', async () => {
      fs.writeFileSync(file('blocked'), 'not a directory');

      await expect(
        run(
          'configure',
          '--json',
          '--defaults',
          '--locales',
          'fr',
          '--translations-dir',
          'blocked/tx',
          '--no-dev-credentials'
        )
      ).rejects.toThrow(/ENOTDIR|EEXIST/);

      expect(events().at(-1)).toMatchObject({
        type: 'result',
        outcome: 'failed',
        completedSteps: [],
      });
      expect(fs.existsSync(file('loadTranslations.js'))).toBe(false);
      expect(fs.existsSync(file('gt.config.json'))).toBe(false);
    });

    it('lets an explicit format list replace the configured formats', async () => {
      writeConfig({
        defaultLocale: 'en',
        locales: ['fr'],
        custom: true,
        files: {
          md: { include: ['docs/[locale]/*.md'] },
          json: { include: ['i18n/[locale].json'], exclude: ['x'] },
          gt: { output: 'public/_gt/[locale].json' },
        },
      });
      const args = ['configure', ...local, '--no-dev-credentials'];

      await run(...args, '--file-formats', 'json');
      expect(readConfig()).toMatchObject({
        custom: true,
        files: {
          json: { include: ['i18n/[locale].json'], exclude: ['x'] },
          gt: { output: 'public/_gt/[locale].json' },
        },
      });
      expect(readConfig().files.md).toBeUndefined();

      await run(...args, '--file-formats', 'none');
      expect(readConfig().files).toEqual({
        gt: { output: 'public/_gt/[locale].json' },
      });
    });

    it('keeps an explicit CDN switch on later default runs', async () => {
      writeConfig({
        defaultLocale: 'en',
        locales: ['fr'],
        files: {
          gt: { output: 'public/_gt/[locale].json', parsingFlags: { a: 1 } },
        },
      });
      const args = ['configure', ...local, '--no-dev-credentials'];

      await run(...args, '--storage', 'cdn');
      await run(...args);

      expect(readConfig()).toMatchObject({
        files: { gt: { publish: true, parsingFlags: { a: 1 } } },
      });
      expect(readConfig().files.gt.output).toBeUndefined();

      writeConfig({
        defaultLocale: 'en',
        locales: ['fr'],
        publish: true,
        files: { gt: { output: 'public/_gt/[locale].json' } },
      });
      await run(...args);
      expect(readConfig()).toMatchObject({
        publish: true,
        files: { gt: { output: 'public/_gt/[locale].json' } },
      });
    });

    it.each([
      [{ name: 'next-app', type: 'react' } as const],
      [{ name: 'mintlify' } as const],
    ])(
      'answers the Locadex choice from --defaults for %o',
      async (framework) => {
        vi.mocked(detectFramework).mockResolvedValue(framework);

        await run(
          'init',
          '--json',
          '--defaults',
          '--no-react-setup',
          '--locales',
          'fr',
          '--no-dev-credentials'
        );

        expect(open).not.toHaveBeenCalled();
        expect(events()).toEqual([
          expect.objectContaining({ type: 'result', outcome: 'success' }),
        ]);
      }
    );

    it('asks before creating a project when the account has none', async () => {
      vi.mocked(api.listProjects).mockResolvedValue([]);
      vi.mocked(api.listOrgs).mockResolvedValue([{ id: 'o1', name: 'Acme' }]);
      vi.mocked(logging.promptConfirm).mockResolvedValue(false);

      await expect(
        run(
          'init',
          '--defaults',
          '--dev-credentials',
          '--project-name',
          'App',
          '--org-id',
          'o1',
          '--locales',
          'fr'
        )
      ).rejects.toThrow('No project was chosen');

      expect(logging.promptConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('Create a new project?'),
        })
      );
      expect(api.createProject).not.toHaveBeenCalled();
      expect(api.createProjectApiKey).not.toHaveBeenCalled();
      expect(fs.readdirSync(appDirectory)).toEqual(['package.json']);
    });

    it('requires [locale] in supplied file patterns', async () => {
      await expect(
        run('configure', ...local, '--file-patterns', 'md=docs/*.md')
      ).rejects.toThrow('"docs/*.md" must include [locale]');
      expect(fs.readdirSync(appDirectory)).toEqual(['package.json']);
    });
  });

  describe('rerun regressions', () => {
    it('reports argument errors through the exit hook as a JSON result', async () => {
      vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
        throw new Error(`exit ${code}`);
      }) as typeof process.exit);
      vi.spyOn(process.stderr, 'write').mockReturnValue(true);

      for (const [args, message] of [
        [['init', '--json', '--storage', 'invalid'], "argument 'invalid'"],
        [['configure', '--json', '--nope'], "unknown option '--nope'"],
        [['init', '--json', '--locales'], "'--locales <locales...>' argument"],
      ] as const) {
        stdoutEvents = [];
        await expect(runAsGiven(...args)).rejects.toThrow('exit 1');
        expect(events()).toEqual([
          {
            type: 'result',
            command: args[0],
            outcome: 'failed',
            completedSteps: [],
            error: expect.stringContaining(message),
          },
        ]);
      }

      stdoutEvents = [];
      await expect(run('configure', '--storage', 'invalid')).rejects.toThrow(
        'exit 1'
      );
      expect(events()).toEqual([]);

      fs.writeFileSync(
        file('package.blood'),
        'Package { name: "demo", deps: [] }'
      );
      await expect(runAsGiven('init', '--json', '--locales')).rejects.toThrow(
        'exit 1'
      );
      expect(events()).toEqual([
        {
          type: 'result',
          command: 'init',
          outcome: 'failed',
          completedSteps: [],
          error: expect.stringContaining('--locales'),
        },
      ]);
    });

    const configure = (...args: string[]) =>
      run('configure', '--json', '--defaults', '--no-dev-credentials', ...args);
    const writeConfig = (config: Record<string, unknown>) =>
      fs.writeFileSync(file('gt.config.json'), JSON.stringify(config));

    it('reports and writes nothing for gt.config.json on a no-op rerun', async () => {
      await configure('--locales', 'fr');
      expect(events().at(-1)).toMatchObject({
        completedSteps: [
          'created loadTranslations.js',
          'created gt.config.json',
        ],
      });
      const config = fs.readFileSync(file('gt.config.json'), 'utf8');
      expect(config.endsWith('}\n')).toBe(true);
      vi.mocked(logger.step).mockClear();
      vi.mocked(logger.success).mockClear();
      stdoutEvents = [];

      await configure('--locales', 'fr');

      expect(events().at(-1)).toMatchObject({
        outcome: 'success',
        completedSteps: [],
      });
      expect(fs.readFileSync(file('gt.config.json'), 'utf8')).toBe(config);
      const output = [
        ...vi.mocked(logger.step).mock.calls,
        ...vi.mocked(logger.success).mock.calls,
      ].join('\n');
      expect(output).not.toMatch(/(Created|Updated) config file/);
    });

    it.each([
      ['--no-dev-credentials', '--live-translations'],
      ['--dev-credentials', '--no-live-translations'],
      ['--dev-credentials', '--live-translations'],
      ['--no-dev-credentials', '--no-live-translations'],
    ])(
      'rejects %s with %s before any change',
      async (credentialsFlag, liveFlag) => {
        vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
          throw new Error(`exit ${code}`);
        }) as typeof process.exit);
        vi.spyOn(process.stderr, 'write').mockReturnValue(true);

        await expect(
          run(
            'configure',
            '--json',
            '--defaults',
            '--locales',
            'fr',
            credentialsFlag,
            liveFlag
          )
        ).rejects.toThrow('exit 1');

        expect(events()).toEqual([
          expect.objectContaining({
            type: 'result',
            command: 'configure',
            outcome: 'failed',
            completedSteps: [],
            error: expect.stringContaining(
              `option '${credentialsFlag}' cannot be used with option '${liveFlag}'`
            ),
          }),
        ]);
        expect(hasLogin).not.toHaveBeenCalled();
        expect(fs.readdirSync(appDirectory)).toEqual(['package.json']);
      }
    );

    it('names both credential answers when --defaults leaves them open', async () => {
      const error = await run(
        'init',
        '--json',
        '--defaults',
        '--locales',
        'fr',
        '--storage',
        'cdn'
      ).catch((caught: Error) => caught);

      expect(error).toBeInstanceOf(Error);
      expect(error?.message).toContain(
        'Setup needs these options: --dev-credentials or --no-dev-credentials'
      );
      expect(error?.message).not.toContain('add --defaults');
      expect(events().at(-1)).toMatchObject({
        outcome: 'failed',
        missingOptions: ['--dev-credentials or --no-dev-credentials'],
      });
    });

    it('reads and writes an extensionless --config with its .json extension', async () => {
      writeConfig({ defaultLocale: 'en', locales: ['fr'] });
      fs.renameSync(file('gt.config.json'), file('custom.json'));

      await configure('--config', 'custom', '--locales', 'de');

      expect(fs.existsSync(file('custom'))).toBe(false);
      expect(
        JSON.parse(fs.readFileSync(file('custom.json'), 'utf8'))
      ).toMatchObject({
        locales: ['de'],
      });
    });

    it('keeps a root translations directory on a rerun', async () => {
      writeConfig({
        defaultLocale: 'en',
        locales: ['fr'],
        files: { gt: { output: '[locale].json' } },
      });

      await configure();

      expect(readConfig().files.gt.output).toBe('[locale].json');
    });

    it('accepts a file-only project whose configured format is not offered by setup', async () => {
      useFreshApp({ name: 'docs', devDependencies: { gt: '*' } });
      writeConfig({
        defaultLocale: 'en',
        locales: ['fr'],
        files: { pot: { include: ['locales/[locale].pot'] } },
      });

      await configure();

      expect(events().at(-1)).toMatchObject({ outcome: 'success' });
      expect(readConfig().files.pot).toEqual({
        include: ['locales/[locale].pot'],
      });
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it('warns that --file-formats keeps a configured format setup does not offer', async () => {
      useFreshApp({ name: 'docs', devDependencies: { gt: '*' } });
      writeConfig({
        defaultLocale: 'en',
        locales: ['fr'],
        files: { pot: { include: ['locales/[locale].pot'] } },
      });

      await configure('--file-formats', 'none');

      expect(readConfig().files.pot).toEqual({
        include: ['locales/[locale].pot'],
      });
      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('files.pot')
      );
    });

    it('points the generated loader at a changed translations directory', async () => {
      await configure('--locales', 'fr', '--translations-dir', './old-tx');
      fs.mkdirSync(file('new-tx'));
      fs.writeFileSync(file('new-tx/fr.json'), '{"kept":"yes"}');
      stdoutEvents = [];

      await configure('--translations-dir', 'new-tx');

      const loader = fs.readFileSync(file('loadTranslations.js'), 'utf8');
      expect(loader).toContain('import(`./new-tx/${locale}.json`)');
      expect(loader).not.toContain('old-tx');
      expect(readConfig().files.gt.output).toBe(
        path.join('new-tx', '[locale].json')
      );
      expect(fs.readFileSync(file('new-tx/fr.json'), 'utf8')).toBe(
        '{"kept":"yes"}'
      );
      expect(events().at(-1)).toMatchObject({
        outcome: 'success',
        completedSteps: [
          'updated loadTranslations.js',
          'updated gt.config.json',
        ],
      });
    });

    // gt-next resolves loadTranslations.ts before loadTranslations.js.
    it('asks to update an existing TypeScript loader instead of adding an unused JS one', async () => {
      fs.mkdirSync(file('src'));
      const loader =
        'export default (locale: string) => import(`../old-tx/${locale}.json`);\n';
      fs.writeFileSync(file('src/loadTranslations.ts'), loader);
      writeConfig({
        defaultLocale: 'en',
        locales: ['fr'],
        files: { gt: { output: 'old-tx/[locale].json' } },
      });

      await configure('--translations-dir', 'new-tx');

      expect(fs.readFileSync(file('src/loadTranslations.ts'), 'utf8')).toBe(
        loader
      );
      expect(fs.existsSync(file('src/loadTranslations.js'))).toBe(false);
      // The updated loader can build before translations are downloaded.
      expect(fs.readFileSync(file('new-tx/fr.json'), 'utf8')).toBe('{}');
      expect(events().at(-1)).toMatchObject({
        outcome: 'needs_human_action',
        completedSteps: ['updated gt.config.json'],
        actions: [expect.stringMatching(/src\/loadTranslations\.ts.*new-tx/)],
      });
    });

    it('reports the local loader left in place after switching to the CDN', async () => {
      await configure('--locales', 'fr', '--translations-dir', 'old-tx');
      stdoutEvents = [];

      await configure('--storage', 'cdn', '--project-id', 'p1');

      expect(readConfig().files.gt).toEqual({ publish: true });
      expect(fs.existsSync(file('loadTranslations.js'))).toBe(true);
      expect(events().at(-1)).toMatchObject({
        outcome: 'needs_human_action',
        actions: [expect.stringMatching(/Delete loadTranslations\.js/)],
      });
    });

    // gt-next falls back to the next loader once the first is deleted.
    it('names every loadTranslations file gt-next could fall back to after switching to the CDN', async () => {
      await configure('--locales', 'fr', '--translations-dir', 'old-tx');
      fs.mkdirSync(file('src'));
      fs.writeFileSync(file('loadTranslations.ts'), 'export default {};\n');
      fs.writeFileSync(file('src/loadTranslations.js'), 'export default {};\n');
      stdoutEvents = [];

      await configure('--storage', 'cdn', '--project-id', 'p1');

      const [action] = events().at(-1).actions;
      for (const loader of [
        'loadTranslations.ts,',
        'loadTranslations.js,',
        'src/loadTranslations.js',
      ]) {
        expect(action).toContain(loader);
      }
    });

    it.each(['public/old/', './public/old/'])(
      'repairs locales and updates the generated loader after configuring %s',
      async (directory) => {
        await configure('--locales', 'fr', '--translations-dir', directory);
        fs.writeFileSync(file('public/old/fr.json'), '{"hello":"bonjour"}');
        stdoutEvents = [];

        await configure('--locales', 'fr', 'de');

        expect(fs.readFileSync(file('public/old/de.json'), 'utf8')).toBe('{}');
        expect(fs.readFileSync(file('public/old/fr.json'), 'utf8')).toBe(
          '{"hello":"bonjour"}'
        );
        expect(events().at(-1)).toMatchObject({ outcome: 'success' });
        stdoutEvents = [];

        await configure('--translations-dir', 'public/new');

        expect(fs.readFileSync(file('loadTranslations.js'), 'utf8')).toContain(
          'import(`./public/new/${locale}.json`)'
        );
        expect(readConfig().files.gt.output).toBe(
          path.join('public/new', '[locale].json')
        );
        expect(fs.existsSync(file('public/new/de.json'))).toBe(true);
        expect(events().at(-1)).toMatchObject({ outcome: 'success' });
        expect(hasLogin).not.toHaveBeenCalled();
        expect(login).not.toHaveBeenCalled();
        expect(api.createProject).not.toHaveBeenCalled();
        expect(api.createProjectApiKey).not.toHaveBeenCalled();
      }
    );

    it('keeps a custom loader and asks for a manual update when the directory changes', async () => {
      await configure('--locales', 'fr', '--translations-dir', 'old-tx');
      const custom = 'export default async () => ({ custom: true });\n';
      fs.writeFileSync(file('loadTranslations.js'), custom);

      stdoutEvents = [];
      await configure('--translations-dir', 'old-tx');
      expect(events().at(-1)).toMatchObject({ outcome: 'success' });

      stdoutEvents = [];
      await configure('--translations-dir', 'new-tx');
      expect(fs.readFileSync(file('loadTranslations.js'), 'utf8')).toBe(custom);
      expect(events().at(-1)).toMatchObject({
        type: 'result',
        outcome: 'needs_human_action',
        completedSteps: ['updated gt.config.json'],
        actions: [expect.stringContaining('new-tx')],
      });
      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('loadTranslations.js')
      );
    });

    describe('Vite loader', () => {
      const viteLoader = () =>
        fs.readFileSync(file('src/loadTranslations.ts'), 'utf8');

      beforeEach(async () => {
        vi.mocked(detectFramework).mockResolvedValue({
          name: 'vite',
          type: 'react',
        });
        fs.writeFileSync(
          file('index.html'),
          '<script type="module" src="/src/main.tsx"></script>\n'
        );
        fs.mkdirSync(file('src'));
        fs.writeFileSync(file('src/main.tsx'), '// app');
        installGTReact();
        fs.writeFileSync(
          file('vite.config.ts'),
          "import { defineConfig } from 'vite'\n\nexport default defineConfig({\n  plugins: [],\n})\n"
        );
        await configure('--locales', 'fr', '--translations-dir', 'old-tx');
        await run(
          'init',
          '--json',
          '--defaults',
          '--no-dev-credentials',
          '--react-setup'
        );
        expect(viteLoader()).toContain('import(`../old-tx/${locale}.json`)');
        expect(fs.readFileSync(file('vite.config.ts'), 'utf8')).toContain(
          'plugins: [gtReact()]'
        );
        stdoutEvents = [];
      });

      it('preserves an app-owned GT bootstrap and reports the review action', async () => {
        const html = '<script type="module" src="/src/index.ts"></script>\n';
        const bootstrap = `import { initializeGTSPA } from 'gt-react/spa';
import config from '../gt.config.json';
import loadTranslations from './loadTranslations';
await initializeGTSPA({ ...config, loadTranslations });
await import('./main');
`;
        fs.writeFileSync(file('index.html'), html);
        fs.writeFileSync(file('src/index.ts'), bootstrap);
        const loader = viteLoader();
        await run(
          'init',
          '--json',
          '--defaults',
          '--no-dev-credentials',
          '--react-setup',
          '--translations-dir',
          'new-tx'
        );
        expect(fs.readFileSync(file('index.html'), 'utf8')).toBe(html);
        expect(fs.readFileSync(file('src/index.ts'), 'utf8')).toBe(bootstrap);
        expect(viteLoader()).toBe(loader);
        expect(events().at(-1)).toMatchObject({
          outcome: 'needs_human_action',
          actions: [
            expect.stringMatching(/src\/index\.ts.*gt\.config\.json.*new-tx/),
          ],
        });
        expect(events().at(-1)?.completedSteps).not.toContain(
          'configured initializeGTSPA'
        );
      });

      it.each(['configure', 'init'])(
        '%s points the generated loader at a changed directory',
        async (command) => {
          await run(
            command,
            '--json',
            '--defaults',
            '--no-dev-credentials',
            '--translations-dir',
            'new-tx',
            ...(command === 'init' ? ['--react-setup'] : [])
          );

          expect(viteLoader()).toContain('import(`../new-tx/${locale}.json`)');
          expect(fs.existsSync(file('new-tx/fr.json'))).toBe(true);
          expect(events().at(-1)).toMatchObject({ outcome: 'success' });
          if (command === 'configure') {
            expect(events().at(-1)?.completedSteps).toEqual([
              'updated src/loadTranslations.ts',
              'updated gt.config.json',
            ]);
          }
        }
      );

      it('configure repairs locale files without changing the directory or app source', async () => {
        const loader = viteLoader();
        const bootstrap = fs.readFileSync(file('src/gt-entry.ts'), 'utf8');
        const html = fs.readFileSync(file('index.html'), 'utf8');
        fs.writeFileSync(file('old-tx/fr.json'), '{"hello":"bonjour"}');

        await configure('--locales', 'fr', 'de');

        expect(fs.readFileSync(file('old-tx/de.json'), 'utf8')).toBe('{}\n');
        expect(fs.readFileSync(file('old-tx/fr.json'), 'utf8')).toBe(
          '{"hello":"bonjour"}'
        );
        expect(events().at(-1)).toMatchObject({ outcome: 'success' });
        fs.unlinkSync(file('old-tx/fr.json'));
        stdoutEvents = [];

        await configure();

        expect(fs.readFileSync(file('old-tx/fr.json'), 'utf8')).toBe('{}\n');
        expect(readConfig().locales).toEqual(['fr', 'de']);
        expect(viteLoader()).toBe(loader);
        expect(fs.readFileSync(file('src/gt-entry.ts'), 'utf8')).toBe(
          bootstrap
        );
        expect(fs.readFileSync(file('index.html'), 'utf8')).toBe(html);
        expect(events().at(-1)).toMatchObject({ outcome: 'success' });
        expect(events().at(-1)?.completedSteps).not.toContain(
          'updated src/loadTranslations.ts'
        );
        expect(hasLogin).not.toHaveBeenCalled();
        expect(login).not.toHaveBeenCalled();
        expect(api.createProjectApiKey).not.toHaveBeenCalled();
      });

      it('configure keeps the loader and config when the directory cannot be created', async () => {
        const loader = viteLoader();
        const config = fs.readFileSync(file('gt.config.json'), 'utf8');
        fs.writeFileSync(file('blocked'), 'not a directory');

        await expect(
          configure('--translations-dir', 'blocked/tx')
        ).rejects.toThrow(/ENOTDIR|EEXIST/);

        expect(viteLoader()).toBe(loader);
        expect(fs.readFileSync(file('gt.config.json'), 'utf8')).toBe(config);
        expect(events().at(-1)).toMatchObject({
          outcome: 'failed',
          completedSteps: [],
        });
      });

      it('init --no-react-setup keeps the generated loader and asks for a manual update', async () => {
        const loader = viteLoader();

        await run(
          'init',
          '--json',
          '--defaults',
          '--no-dev-credentials',
          '--no-react-setup',
          '--translations-dir',
          'new-tx'
        );

        expect(viteLoader()).toBe(loader);
        expect(readConfig().files.gt.output).toBe(
          path.join('new-tx', '[locale].json')
        );
        const result = events().at(-1);
        expect(result).toMatchObject({
          outcome: 'needs_human_action',
          completedSteps: ['updated gt.config.json'],
          actions: [expect.stringMatching(/src\/loadTranslations\.ts.*new-tx/)],
        });
        expect(result.actions[0]).not.toContain('custom');
      });

      it.each([
        ['configure', [], false],
        ['init', ['--react-setup'], false],
        ['configure', [], true],
        ['init', ['--react-setup'], true],
      ] as const)(
        '%s %j asks for a manual update of a custom loader (static path: %s)',
        async (command, args, staticPath) => {
          const custom = staticPath
            ? viteLoader().replace('../old-tx/', '../old-tx/brand/')
            : 'export default async () => ({ custom: true });\n';
          fs.writeFileSync(file('src/loadTranslations.ts'), custom);

          await run(
            command,
            '--json',
            '--defaults',
            '--no-dev-credentials',
            '--translations-dir',
            'new-tx',
            ...args
          );

          expect(viteLoader()).toBe(custom);
          expect(readConfig().files.gt.output).toBe(
            path.join('new-tx', '[locale].json')
          );
          expect(events().at(-1)).toMatchObject({
            outcome: 'needs_human_action',
            actions: [
              expect.stringMatching(/src\/loadTranslations\.ts.*new-tx/),
            ],
          });
        }
      );

      it('reports the local loader left in the bootstrap after switching to the CDN', async () => {
        const bootstrap = fs.readFileSync(file('src/gt-entry.ts'), 'utf8');

        await configure('--storage', 'cdn', '--project-id', 'p1');

        expect(readConfig().files.gt).toEqual({ publish: true });
        expect(fs.readFileSync(file('src/gt-entry.ts'), 'utf8')).toBe(
          bootstrap
        );
        expect(events().at(-1)).toMatchObject({
          outcome: 'needs_human_action',
          actions: [expect.stringMatching(/loadTranslations.*initializeGTSPA/)],
        });
      });
    });

    it('replaces runtime credentials for another project only when asked', async () => {
      vi.mocked(detectFramework).mockResolvedValue({
        name: 'vite',
        type: 'react',
      });
      vi.stubEnv('GT_PROJECT_ID', 'p1');
      vi.stubEnv('GT_API_KEY', 'gtx-fake-p1-key');
      const args = [
        'init',
        '--json',
        '--defaults',
        '--no-react-setup',
        '--locales',
        'fr',
        '--project-id',
        'p2',
      ];

      await expect(run(...args, '--no-dev-credentials')).rejects.toThrow(
        'belong to project p1, not p2'
      );
      await run(...args, '--dev-credentials');

      expect(api.createProjectApiKey).toHaveBeenCalledWith(
        'p2',
        expect.anything()
      );
      expect(fs.readFileSync(file('.env.local'), 'utf8')).toBe(
        `GT_PROJECT_ID=p2\nGT_API_KEY=${SECRET_KEY}\n`
      );
    });

    it('lists a missing project instead of asking under --json in a terminal', async () => {
      for (const accountProjects of [[], projects]) {
        vi.mocked(api.listProjects).mockResolvedValue(accountProjects);
        const session = new OnboardingSession('init', { json: true });

        await expect(
          resolveDevelopmentProject(session, {} as Settings, {})
        ).resolves.toBeUndefined();
        expect(() => session.assertResolved()).toThrow(
          'Setup needs these options: --project-id or --create-project'
        );
      }
      for (const prompt of prompts) expect(prompt).not.toHaveBeenCalled();
    });
  });
});
