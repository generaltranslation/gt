import { Command } from 'commander';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { devNull, tmpdir } from 'node:os';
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
vi.mock('../../setup/userInput.js', () => ({
  getDesiredLocales: vi.fn(async () => ({
    defaultLocale: 'en',
    locales: ['es'],
  })),
}));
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
  promptGlobPatterns: vi.fn(async () => './**/[locale]/*.json'),
  promptMultiSelect: vi.fn(async () => ['json']),
  promptSelect: vi.fn(),
  promptText: vi.fn(),
}));
vi.mock('../../console/logger.js', () => ({
  logger: {
    createSpinner: vi.fn(() => ({ start: vi.fn(), stop: vi.fn() })),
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

import { hasLogin, login } from '@generaltranslation/auth';
import { logger } from '../../console/logger.js';
import {
  logErrorAndExit,
  promptConfirm,
  promptSelect,
  promptText,
} from '../../console/logging.js';
import { detectFramework } from '../../setup/detectFramework.js';
import { BaseCLI } from '../base.js';

const projects = [
  { id: 'p1', name: 'Docs', orgId: 'o1', orgName: 'Acme' },
  { id: 'p2', name: 'App', orgId: 'o1', orgName: 'Acme' },
];
const mintedKey = {
  id: 'key-id',
  name: 'Development key (gt init)',
  key: 'gtx-secret-development-key',
  permissions: ['project:translations:generate' as const],
  createdAt: '2026-01-01T00:00:00.000Z',
  lastUsedAt: null,
};
const GT_ENV = [
  'GT_API_KEY',
  'GT_PROJECT_ID',
  'GT_DEV_API_KEY',
  'NEXT_PUBLIC_GT_PROJECT_ID',
  'NEXT_PUBLIC_GT_DEV_API_KEY',
];

async function runInit(...args: string[]): Promise<void> {
  const program = new Command().exitOverride();
  new BaseCLI(program, 'base');
  await program.parseAsync(['init', ...args], { from: 'user' });
}

const originalTerminal = {
  stdin: process.stdin.isTTY,
  stdout: process.stdout.isTTY,
};
function setTerminal(isTTY: boolean): void {
  process.stdin.isTTY = isTTY;
  process.stdout.isTTY = isTTY;
}
function restoreTerminal(): void {
  process.stdin.isTTY = originalTerminal.stdin;
  process.stdout.isTTY = originalTerminal.stdout;
}

function loggedOutput(): string {
  return [
    ...Object.values(logger).flatMap((fn) => vi.mocked(fn).mock.calls.flat()),
    ...vi.mocked(logErrorAndExit).mock.calls.flat(),
  ].join('\n');
}

describe('init development credentials', () => {
  const originalCwd = process.cwd();
  let appDirectory: string;
  const envPath = () => path.join(appDirectory, '.env.local');

  beforeEach(() => {
    vi.clearAllMocks();
    // These cases answer prompts, which setup only shows in a terminal.
    setTerminal(true);
    // Drop once-queued answers left by tests that stopped before a prompt.
    vi.mocked(promptSelect).mockReset();
    vi.mocked(promptText).mockReset();
    for (const name of GT_ENV) vi.stubEnv(name, undefined);
    appDirectory = fs.mkdtempSync(path.join(tmpdir(), 'gt-init-credentials-'));
    // oauth.js is fully mocked; sandbox the credential store anyway so no
    // code path can reach the real user's login files.
    vi.stubEnv('XDG_CONFIG_HOME', path.join(appDirectory, 'xdg-config'));
    vi.stubEnv('XDG_STATE_HOME', path.join(appDirectory, 'xdg-state'));
    fs.writeFileSync(
      path.join(appDirectory, 'package.json'),
      JSON.stringify({ name: 'example-app', devDependencies: { gt: '*' } })
    );
    // Setup resolves config paths relative to the real working directory.
    process.chdir(appDirectory);
    vi.mocked(detectFramework).mockResolvedValue({ name: undefined });
    vi.mocked(hasLogin).mockResolvedValue(true);
    vi.mocked(promptConfirm).mockResolvedValue(true); // use defaults
    vi.mocked(api.listProjects).mockResolvedValue(projects);
    vi.mocked(api.createProjectApiKey).mockResolvedValue(mintedKey);
  });

  afterEach(() => {
    restoreTerminal();
    process.chdir(originalCwd);
    vi.unstubAllEnvs();
    fs.rmSync(appDirectory, { recursive: true, force: true });
  });

  it('lets a signed-in user pick an existing project without touching organizations', async () => {
    vi.mocked(promptSelect).mockResolvedValueOnce(projects[1]);

    await runInit();

    expect(login).not.toHaveBeenCalled();
    expect(api.listOrgs).not.toHaveBeenCalled();
    expect(api.createProjectApiKey).toHaveBeenCalledTimes(1);
    expect(api.createProjectApiKey).toHaveBeenCalledWith('p2', {
      name: 'Development key (gt init)',
      permissions: ['project:translations:generate'],
    });
    expect(fs.readFileSync(envPath(), 'utf8')).toBe(
      'GT_PROJECT_ID=p2\nGT_API_KEY=gtx-secret-development-key\n'
    );
    expect(loggedOutput()).not.toContain('gtx-secret-development-key');
    expect(logger.endCommand).toHaveBeenCalledWith(
      expect.stringContaining('Done!')
    );
  });

  // Pressing Enter at the credentials prompt accepts its default.
  function pressEnterForCredentials(): void {
    vi.mocked(promptConfirm).mockImplementation(
      async ({ message, defaultValue }) =>
        message.includes('hot-reload key') ? (defaultValue ?? false) : true
    );
  }

  it('defaults the credentials prompt to Yes and says it signs in when signed out', async () => {
    vi.mocked(hasLogin).mockResolvedValue(false);
    pressEnterForCredentials();
    vi.mocked(promptSelect).mockResolvedValueOnce(projects[1]);

    await runInit();

    expect(promptConfirm).toHaveBeenCalledWith({
      message:
        'Would you like to sign in to General Translation and set up a project ID and hot-reload key in .env.local?',
      defaultValue: true,
    });
    expect(login).toHaveBeenCalledTimes(1);
    expect(api.createProjectApiKey).toHaveBeenCalledTimes(1);
  });

  it('lets a signed-out user decline credentials without signing in', async () => {
    vi.mocked(hasLogin).mockResolvedValue(false);
    vi.mocked(promptConfirm).mockImplementation(
      async ({ message }) => !message.includes('hot-reload key')
    );

    await runInit();

    expect(login).not.toHaveBeenCalled();
    expect(api.createProjectApiKey).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(appDirectory, 'gt.config.json'))).toBe(true);
    expect(fs.existsSync(envPath())).toBe(false);
  });

  it('defaults the credentials prompt to Yes when signed in', async () => {
    pressEnterForCredentials();
    vi.mocked(promptSelect).mockResolvedValueOnce(projects[1]);

    await runInit();

    expect(promptConfirm).toHaveBeenCalledWith({
      message:
        'Would you like to set up a project ID and hot-reload key in .env.local?',
      defaultValue: true,
    });
    expect(login).not.toHaveBeenCalled();
    expect(api.createProjectApiKey).toHaveBeenCalledTimes(1);
  });

  it('names the project and key it created without printing the key', async () => {
    vi.mocked(promptSelect).mockResolvedValueOnce(projects[1]);

    await runInit();

    const success = vi.mocked(logger.success).mock.calls.flat().join('\n');
    expect(success).toContain('App (p2)');
    expect(success).toContain('Development key (gt init)');
    expect(success).not.toContain('gtx-secret-development-key');
  });

  it('forwards --config/--src and the detected framework to config and env output', async () => {
    vi.mocked(detectFramework).mockResolvedValue({
      name: 'next-pages',
      type: 'react',
    });
    // Pages Router app setup is left to the quickstart, so it asks nothing.
    vi.mocked(promptConfirm)
      .mockResolvedValueOnce(false) // recommended defaults
      .mockResolvedValueOnce(true); // set up credentials
    vi.mocked(promptSelect)
      .mockResolvedValueOnce('cdn') // translation storage
      .mockResolvedValueOnce(projects[0]);

    await runInit('--config', 'custom.gt.config.json', '--src', 'src/**/*.tsx');

    const config = JSON.parse(
      fs.readFileSync(path.join(appDirectory, 'custom.gt.config.json'), 'utf8')
    );
    expect(config).toMatchObject({
      defaultLocale: 'en',
      src: ['src/**/*.tsx'],
    });
    expect(fs.existsSync(path.join(appDirectory, 'gt.config.json'))).toBe(
      false
    );
    expect(fs.readFileSync(envPath(), 'utf8')).toBe(
      'GT_PROJECT_ID=p1\nGT_API_KEY=gtx-secret-development-key\n'
    );
  });

  it('signs in first when no API key or login exists', async () => {
    vi.mocked(hasLogin).mockResolvedValue(false);
    vi.mocked(promptSelect).mockResolvedValueOnce(projects[0]);

    await runInit();

    expect(login).toHaveBeenCalledTimes(1);
    expect(vi.mocked(login).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(api.listProjects).mock.invocationCallOrder[0]
    );
  });

  it('skips provisioning for an explicit production key with a configured project', async () => {
    vi.stubEnv('GT_API_KEY', 'gtx-production-key');
    vi.stubEnv('GT_PROJECT_ID', 'p1');
    vi.mocked(hasLogin).mockResolvedValue(false);

    await runInit();

    expect(login).not.toHaveBeenCalled();
    expect(api.createProjectApiKey).not.toHaveBeenCalled();
    expect(fs.existsSync(envPath())).toBe(false);
  });

  it('mints for the configured project ID instead of asking', async () => {
    fs.writeFileSync(
      path.join(appDirectory, 'gt.config.json'),
      JSON.stringify({ projectId: 'configured-project', defaultLocale: 'en' })
    );

    await runInit();

    expect(api.listProjects).not.toHaveBeenCalled();
    expect(promptSelect).not.toHaveBeenCalled();
    expect(api.createProjectApiKey).toHaveBeenCalledWith(
      'configured-project',
      expect.anything()
    );
    expect(fs.readFileSync(envPath(), 'utf8')).toContain(
      'GT_PROJECT_ID=configured-project\n'
    );
  });

  it('creates a project in the chosen organization when none is accessible', async () => {
    vi.mocked(api.listProjects).mockResolvedValue([]);
    vi.mocked(api.listOrgs).mockResolvedValue([
      { id: 'o1', name: 'Acme' },
      { id: 'o2', name: 'Beta' },
    ]);
    vi.mocked(promptSelect).mockResolvedValueOnce('o2');
    vi.mocked(promptText).mockResolvedValueOnce(' New App ');
    vi.mocked(api.createProject).mockResolvedValue({
      id: 'p-new',
      name: 'New App',
      orgId: 'o2',
      defaultLocale: 'en',
      currentLocales: [],
      autoApprove: false,
      cdnEnabled: false,
    });

    await runInit();

    expect(api.createProject).toHaveBeenCalledWith('o2', {
      name: 'New App',
      defaultLocale: 'en',
    });
    expect(api.createProjectApiKey).toHaveBeenCalledWith(
      'p-new',
      expect.anything()
    );
    expect(fs.readFileSync(envPath(), 'utf8')).toContain(
      'GT_PROJECT_ID=p-new\n'
    );
  });

  it('uses the only accessible organization without asking', async () => {
    vi.mocked(promptSelect).mockResolvedValueOnce(null); // Create a new project
    vi.mocked(api.listOrgs).mockResolvedValue([{ id: 'o1', name: 'Acme' }]);
    vi.mocked(promptText).mockResolvedValueOnce('New App');
    vi.mocked(api.createProject).mockResolvedValue({
      id: 'p-new',
      name: 'New App',
      orgId: 'o1',
      defaultLocale: 'en',
      currentLocales: [],
      autoApprove: false,
      cdnEnabled: false,
    });

    await runInit();

    expect(promptSelect).toHaveBeenCalledTimes(1);
    expect(api.createProject).toHaveBeenCalledWith('o1', expect.anything());
  });

  it('fails with guidance when no organizations are accessible', async () => {
    vi.mocked(api.listProjects).mockResolvedValue([]);
    vi.mocked(api.listOrgs).mockResolvedValue([]);

    await expect(runInit()).rejects.toThrow(
      'No accessible organizations were found'
    );
    expect(api.createProjectApiKey).not.toHaveBeenCalled();
    expect(fs.existsSync(envPath())).toBe(false);
  });

  it('lists the accessible organizations when a noninteractive --create-project needs --org-id', async () => {
    setTerminal(false);
    vi.mocked(hasLogin).mockResolvedValue(false);
    vi.mocked(api.listOrgs).mockResolvedValue([
      { id: 'o1', name: 'Acme' },
      { id: 'o2', name: 'Beta' },
    ]);

    await expect(
      runInit(
        '--defaults',
        '--file-patterns',
        'json=./locales/[locale]/*.json',
        '--dev-credentials',
        '--create-project',
        '--project-name',
        'New App'
      )
    ).rejects.toThrow(
      /Setup needs these options: --org-id[\s\S]*Accessible organizations for --org-id:\n {2}- Acme \(o1\)\n {2}- Beta \(o2\)/
    );
    // Only the sign-in reveals how many organizations there are.
    expect(login).toHaveBeenCalledTimes(1);
    expect(api.createProject).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(appDirectory, 'gt.config.json'))).toBe(
      false
    );
  });

  it('lists the accessible organizations when --org-id is not one of them', async () => {
    vi.mocked(api.listOrgs).mockResolvedValue([
      { id: 'o1', name: 'Acme' },
      { id: 'o2', name: 'Beta' },
    ]);

    await expect(
      runInit(
        '--dev-credentials',
        '--create-project',
        '--org-id',
        'o3',
        '--project-name',
        'New App'
      )
    ).rejects.toThrow(
      '--org-id o3 is not an accessible organization; use one of:\n  - Acme (o1)\n  - Beta (o2)'
    );
    expect(api.createProject).not.toHaveBeenCalled();
  });

  it('names the files already changed when project creation is denied', async () => {
    vi.mocked(api.listOrgs).mockResolvedValue([{ id: 'o1', name: 'Acme' }]);
    vi.mocked(api.createProject).mockRejectedValue(
      new ApiError('Forbidden', 403, ErrorCode.PERMISSION_MISSING)
    );

    await expect(
      runInit('--create-project', '--project-name', 'New App')
    ).rejects.toThrow(/Project creation was denied for organization o1/);
    // Creation runs after the app files are written, so the failure says so.
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /Setup stopped after these steps: created gt\.config\.json/
      )
    );
    expect(api.createProjectApiKey).not.toHaveBeenCalled();
    expect(fs.existsSync(envPath())).toBe(false);
  });

  it('reports a forbidden API response for an explicit key without falling back to login', async () => {
    vi.stubEnv('GT_API_KEY', 'gtx-project-key');
    vi.mocked(hasLogin).mockResolvedValue(false);
    vi.mocked(api.listProjects).mockRejectedValueOnce(
      new Error('Invalid API key (401)')
    );

    await expect(runInit()).rejects.toThrow(
      /Failed to set up the development credentials[\s\S]*Invalid API key/
    );
    expect(login).not.toHaveBeenCalled();
    expect(api.createProjectApiKey).not.toHaveBeenCalled();
    expect(fs.existsSync(envPath())).toBe(false);
    expect(logger.endCommand).not.toHaveBeenCalled();
  });

  it.each([[[]], [['--create-project', '--project-name', 'New App']]])(
    'explains how to use a project API key without a project ID (%j)',
    async (args) => {
      vi.stubEnv('GT_API_KEY', 'gtx-api-project-key');

      const error = await runInit(...args).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(Error);
      const { message } = error as Error;
      expect(message).toMatch(
        /project API key, which cannot list or create projects/
      );
      expect(message).toMatch(/--project-id <id> or set GT_PROJECT_ID/);
      expect(message).toMatch(/sign in, or use an Organization API key/);
      expect(message).not.toContain('new GeneralTranslation()');
      expect(api.listProjects).not.toHaveBeenCalled();
      expect(api.listOrgs).not.toHaveBeenCalled();
      expect(api.createProjectApiKey).not.toHaveBeenCalled();
      expect(fs.existsSync(envPath())).toBe(false);
    }
  );

  it('does not mint a key when the project prompt is cancelled', async () => {
    vi.mocked(promptSelect).mockRejectedValueOnce(new Error('exit 0'));

    await expect(runInit()).rejects.toThrow('exit 0');
    expect(api.createProjectApiKey).not.toHaveBeenCalled();
    expect(fs.existsSync(envPath())).toBe(false);
  });

  function setUpLocalVite(enableLiveTranslations: boolean): void {
    fs.writeFileSync(
      path.join(appDirectory, 'package.json'),
      JSON.stringify({
        name: 'vite-app',
        dependencies: { 'gt-react': '*' },
        devDependencies: { gt: '*' },
      })
    );
    vi.mocked(detectFramework).mockResolvedValue({
      name: 'vite',
      type: 'react',
    });
    vi.mocked(hasLogin).mockResolvedValue(false);
    vi.mocked(promptConfirm).mockImplementation(async ({ message }) =>
      message.includes('live development translations')
        ? enableLiveTranslations
        : false
    );
    vi.mocked(promptSelect)
      .mockResolvedValueOnce('local')
      .mockResolvedValueOnce(projects[0]);
    vi.mocked(promptText).mockResolvedValueOnce('src/_gt');
  }

  it.each([true, false])(
    'offers live credentials for local Vite without requiring them: %s',
    async (enableLiveTranslations) => {
      setUpLocalVite(enableLiveTranslations);

      await runInit();

      expect(promptConfirm).toHaveBeenCalledWith({
        message: expect.stringContaining('live development translations'),
        defaultValue: false,
      });
      expect(login).toHaveBeenCalledTimes(enableLiveTranslations ? 1 : 0);
      expect(api.createProjectApiKey).toHaveBeenCalledTimes(
        enableLiveTranslations ? 1 : 0
      );
      if (enableLiveTranslations) {
        expect(fs.readFileSync(envPath(), 'utf8')).toBe(
          'GT_PROJECT_ID=p1\nGT_API_KEY=gtx-secret-development-key\n'
        );
      } else {
        expect(api.listProjects).not.toHaveBeenCalled();
        expect(fs.existsSync(envPath())).toBe(false);
      }
    }
  );

  // gtReact() passes GT_API_KEY to Vite client code, so no separate key is needed.
  it('does not mint a key for local Vite when GT_API_KEY and a project are configured', async () => {
    setUpLocalVite(true);
    vi.stubEnv('GT_API_KEY', 'gtx-api-key');
    fs.writeFileSync(
      path.join(appDirectory, 'gt.config.json'),
      JSON.stringify({ projectId: 'configured-project', defaultLocale: 'en' })
    );
    const viteConfig =
      "import { defineConfig } from 'vite'\n\nexport default defineConfig({ plugins: [] })\n";
    fs.writeFileSync(path.join(appDirectory, 'vite.config.ts'), viteConfig);

    await runInit();

    expect(promptConfirm).not.toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('live development translations'),
      })
    );
    expect(api.createProjectApiKey).not.toHaveBeenCalled();
    expect(fs.existsSync(envPath())).toBe(false);
    // The existing credentials still need gtReact() to reach the browser.
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('add gtReact() to the plugins of defineConfig')
    );
    expect(
      fs.readFileSync(path.join(appDirectory, 'vite.config.ts'), 'utf8')
    ).toBe(viteConfig);
  });

  it('does not count a framework-prefixed project ID as credentials', async () => {
    setUpLocalVite(true);
    vi.stubEnv('GT_API_KEY', 'gtx-tooling-key');
    vi.stubEnv('VITE_GT_PROJECT_ID', 'prefixed-project');

    await runInit();

    expect(fs.readFileSync(envPath(), 'utf8')).toBe(
      'GT_PROJECT_ID=p1\nGT_API_KEY=gtx-secret-development-key\n'
    );
  });

  // The React setup that registers gtReact() is declined here.
  it('reports the gtReact() plugin when credentials are saved without the React setup', async () => {
    setUpLocalVite(true);
    const viteConfig =
      "import { defineConfig } from 'vite'\n\nexport default defineConfig({ plugins: [] })\n";
    fs.writeFileSync(path.join(appDirectory, 'vite.config.ts'), viteConfig);

    await runInit();

    expect(fs.existsSync(envPath())).toBe(true);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('add gtReact() to the plugins of defineConfig')
    );
    expect(
      fs.readFileSync(path.join(appDirectory, 'vite.config.ts'), 'utf8')
    ).toBe(viteConfig);
  });

  it('explains a denied mint through GT_API_KEY without falling back to login', async () => {
    setUpLocalVite(true);
    vi.stubEnv('GT_API_KEY', 'gtx-tooling-key');
    // A key for another project does not count for this one.
    vi.stubEnv('GT_PROJECT_ID', 'other-project');
    fs.writeFileSync(
      path.join(appDirectory, 'gt.config.json'),
      JSON.stringify({ projectId: 'configured-project', defaultLocale: 'en' })
    );
    const details = 'Project API keys cannot create other keys';
    vi.mocked(api.createProjectApiKey).mockRejectedValue(
      new ApiError(details, 403, ErrorCode.PERMISSION_MISSING)
    );

    const error = await runInit().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    const { message } = error as Error;
    expect(message).toMatch(
      /Development key creation was denied for project configured-project because GT_API_KEY is set/
    );
    expect(message).toMatch(
      /Remove GT_API_KEY from your shell and from \.env, \.env\.local, \.env\.production/
    );
    expect(message).not.toContain('gt login');
    expect(login).not.toHaveBeenCalled();
    expect(api.createProjectApiKey).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(envPath())).toBe(false);
    expect(logger.endCommand).not.toHaveBeenCalled();
  });

  it('explains a denied mint for a signed-in user without blaming an API key', async () => {
    fs.writeFileSync(
      path.join(appDirectory, 'gt.config.json'),
      JSON.stringify({ projectId: 'configured-project', defaultLocale: 'en' })
    );
    vi.mocked(api.createProjectApiKey).mockRejectedValue(
      new ApiError('Forbidden', 403, ErrorCode.PERMISSION_NOT_GRANTABLE)
    );

    const error = await runInit().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    const { message } = error as Error;
    expect(message).toMatch(
      /Development key creation was denied for project configured-project[\s\S]*project:api_keys:write/
    );
    expect(message).not.toMatch(/GT_API_KEY|API key/);
    expect(fs.existsSync(envPath())).toBe(false);
  });

  it('explains a denied project creation through GT_API_KEY', async () => {
    vi.stubEnv('GT_API_KEY', 'gtx-project-key');
    vi.mocked(api.listOrgs).mockResolvedValue([{ id: 'o1', name: 'Acme' }]);
    vi.mocked(api.createProject).mockRejectedValue(
      new ApiError('Forbidden', 403, ErrorCode.PERMISSION_MISSING)
    );

    const error = await runInit(
      '--create-project',
      '--project-name',
      'New App'
    ).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    const { message } = error as Error;
    expect(message).toMatch(
      /Project creation was denied for organization o1 because GT_API_KEY is set/
    );
    expect(message).toMatch(/organization key with org:projects:create/);
    expect(message).not.toContain('Ask an organization admin');
    expect(login).not.toHaveBeenCalled();
    expect(api.createProjectApiKey).not.toHaveBeenCalled();
    expect(fs.existsSync(envPath())).toBe(false);
  });

  it('points to the existing project when indexing fails during setup', async () => {
    vi.mocked(api.listOrgs).mockResolvedValue([{ id: 'o1', name: 'Acme' }]);
    api.createProject.mockRejectedValue(
      ApiError.fromResponse(
        { code: 'project_created_indexing_failed', projectId: 'prj_created' },
        new Response(null, { status: 500 })
      )
    );
    await expect(
      runInit('--create-project', '--project-name', 'New App')
    ).rejects.toThrow(/--project-id prj_created/);
    expect(api.createProjectApiKey).not.toHaveBeenCalled();
    expect(fs.existsSync(envPath())).toBe(false);
  });

  it('explains the project limit without creating a key', async () => {
    vi.mocked(api.listOrgs).mockResolvedValue([{ id: 'o1', name: 'Acme' }]);
    vi.mocked(api.createProject).mockRejectedValue(
      new ApiError(
        'The organization reached its project limit.',
        409,
        ErrorCode.PROJECT_LIMIT_REACHED
      )
    );

    const error = await runInit(
      '--create-project',
      '--project-name',
      'New App'
    ).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    const { message } = error as Error;
    expect(message).toMatch(
      /organization reached its project limit[\s\S]*delete an unused project or upgrade your plan, or rerun with --project-id <id>/
    );
    expect(message).toContain('Details: ApiError: The organization reached');
    expect(api.createProjectApiKey).not.toHaveBeenCalled();
    expect(fs.existsSync(envPath())).toBe(false);
  });

  it('stops before any change or key when .env.local cannot be edited safely', async () => {
    const existing = 'OTHER="first\nGT_PROJECT_ID=embedded\nlast"\n';
    fs.writeFileSync(envPath(), existing);
    vi.mocked(promptSelect).mockResolvedValueOnce(projects[0]);

    await expect(runInit()).rejects.toThrow('Cannot safely update .env.local');
    expect(api.listProjects).not.toHaveBeenCalled();
    expect(api.createProjectApiKey).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(appDirectory, 'gt.config.json'))).toBe(
      false
    );
    expect(fs.readFileSync(envPath(), 'utf8')).toBe(existing);
    expect(logger.endCommand).not.toHaveBeenCalled();
    expect(loggedOutput()).not.toContain('gtx-secret-development-key');
  });

  it('fails before minting a key when .env.local cannot be written', async () => {
    fs.mkdirSync(envPath()); // a directory where the file should be

    await expect(runInit()).rejects.toThrow(
      /Failed to set up the development credentials[\s\S]*is not a regular file/
    );
    expect(api.createProjectApiKey).not.toHaveBeenCalled();
    expect(logger.endCommand).not.toHaveBeenCalled();
    expect(loggedOutput()).not.toContain('gtx-secret-development-key');
  });

  describe('in a Git repository', () => {
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args],
        {
          cwd: appDirectory,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        }
      );

    beforeEach(() => {
      vi.stubEnv('GIT_CONFIG_GLOBAL', devNull);
      vi.stubEnv('GIT_CONFIG_SYSTEM', devNull);
      git('init', '-q');
    });

    it('fails before minting a key when .env.local is tracked', async () => {
      const existing = 'KEEP=1\n';
      fs.writeFileSync(envPath(), existing);
      git('add', '.env.local');
      git('commit', '-q', '-m', 'add env');

      await expect(runInit()).rejects.toThrow(
        /Failed to set up the development credentials[\s\S]*\.env\.local is tracked by Git/
      );
      expect(api.listProjects).not.toHaveBeenCalled();
      expect(api.createProjectApiKey).not.toHaveBeenCalled();
      expect(fs.readFileSync(envPath(), 'utf8')).toBe(existing);
      expect(fs.existsSync(path.join(appDirectory, '.gitignore'))).toBe(false);
      expect(logger.endCommand).not.toHaveBeenCalled();
    });

    it('fails before minting a key when an inherited GIT_DIR hides that .env.local is tracked', async () => {
      const existing = 'KEEP=1\n';
      fs.writeFileSync(envPath(), existing);
      git('add', '.env.local');
      git('commit', '-q', '-m', 'add env');
      vi.stubEnv('GIT_DIR', path.join(appDirectory, 'missing.git'));

      await expect(runInit()).rejects.toThrow(
        /Failed to set up the development credentials[\s\S]*GIT_DIR/
      );
      expect(api.createProjectApiKey).not.toHaveBeenCalled();
      expect(fs.readFileSync(envPath(), 'utf8')).toBe(existing);
      expect(fs.existsSync(path.join(appDirectory, '.gitignore'))).toBe(false);
      expect(logger.endCommand).not.toHaveBeenCalled();
    });

    it('ignores an existing untracked .env.local before saving the key', async () => {
      fs.writeFileSync(envPath(), 'KEEP=1\n');
      vi.mocked(promptSelect).mockResolvedValueOnce(projects[1]);

      await runInit();

      expect(fs.readFileSync(envPath(), 'utf8')).toBe(
        'KEEP=1\nGT_PROJECT_ID=p2\nGT_API_KEY=gtx-secret-development-key\n'
      );
      expect(
        fs.readFileSync(path.join(appDirectory, '.gitignore'), 'utf8')
      ).toBe('.env.local\n');
      expect(() => git('check-ignore', '-q', '.env.local')).not.toThrow();
      expect(git('status', '--porcelain', '--', '.env.local')).toBe('');
    });
  });
});
