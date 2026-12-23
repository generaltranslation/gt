import { ApiError } from '@generaltranslation/api';
import chalk from 'chalk';
import { Command } from 'commander';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Settings } from '../../types/index.js';

// Every command here runs through the real Commander program; settings, the
// API client, sign-in and console output are mocked.
vi.mock('../../config/generateSettings.js', () => ({
  generateSettings: vi.fn(),
  DEFAULT_PYTHON_SRC_EXCLUDES: [],
}));
vi.mock('../../config/resolveConfig.js', () => ({
  resolveConfig: vi.fn(),
}));
const api = vi.hoisted(() => ({
  queryJobs: vi.fn(),
  createOrgApiKey: vi.fn(),
  createProject: vi.fn(),
  createProjectApiKey: vi.fn(),
}));
vi.mock('generaltranslation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('generaltranslation')>()),
  GeneralTranslation: (await import('./forwardingGT.js')).forwardingGT(api),
}));
vi.mock('@generaltranslation/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@generaltranslation/auth')>()),
  login: vi.fn(),
  logout: vi.fn(),
  whoAmI: vi.fn(),
}));
vi.mock('../../console/logging.js', () => ({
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
  promptMultiSelect: vi.fn(),
  promptSelect: vi.fn(),
  promptText: vi.fn(),
}));
vi.mock('../../console/logger.js', () => ({
  logger: {
    endCommand: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    message: vi.fn(),
    step: vi.fn(),
    success: vi.fn(),
    warn: vi.fn(),
    setQuiet: vi.fn(),
    setConsoleOutput: vi.fn(),
  },
}));
vi.mock('../../translation/stage.js', () => ({
  aggregateInlineTranslations: vi.fn(),
}));
vi.mock('../commands/download.js', () => ({
  handleDownload: vi.fn(),
}));
vi.mock('../commands/translate.js', () => ({
  handleTranslate: vi.fn(),
  postProcessTranslations: vi.fn(),
}));
vi.mock('../../state/recentDownloads.js', () => ({
  getNeedsPostprocessing: vi.fn(),
  clearDownloaded: vi.fn(),
}));
vi.mock('../../utils/splitMintlifyLanguageRefs.js', () => ({
  splitMintlifyLanguageRefs: vi.fn(),
}));
vi.mock('../../utils/sharedStaticAssets.js', () => ({
  processSharedStaticAssets: vi.fn(),
  mirrorAssetsToLocales: vi.fn(),
}));
vi.mock('../../console/displayTranslateSummary.js', () => ({
  displayTranslateSummary: vi.fn(),
}));

import { GeneralTranslation } from 'generaltranslation';
import { login, UserAuthError } from '@generaltranslation/auth';
import { generateSettings } from '../../config/generateSettings.js';
import { resolveConfig } from '../../config/resolveConfig.js';
import { displayTranslateSummary } from '../../console/displayTranslateSummary.js';
import {
  noFilesError,
  outdatedTranslationFilesError,
  skippedSourceFilesCheckError,
  skippedSourceFilesWarning,
} from '../../console/index.js';
import { logger } from '../../console/logger.js';
import {
  clearDownloaded,
  getNeedsPostprocessing,
} from '../../state/recentDownloads.js';
import { mirrorAssetsToLocales } from '../../utils/sharedStaticAssets.js';
import { splitMintlifyLanguageRefs } from '../../utils/splitMintlifyLanguageRefs.js';
import { aggregateInlineTranslations } from '../../translation/stage.js';
import { BaseCLI } from '../base.js';
import { InlineCLI } from '../inline.js';
import { handleDownload } from '../commands/download.js';
import { postProcessTranslations } from '../commands/translate.js';

const settings = {
  apiKey: 'gtx-api-key',
  projectId: 'project-id',
} as Settings;

function createProgram(): Command {
  const program = new Command().exitOverride();
  program.configureOutput({ writeErr: vi.fn(), writeOut: vi.fn() });
  new BaseCLI(program, 'base');
  return program;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(generateSettings).mockResolvedValue(settings);
});

const SECRET = 'gtx-api-new-secret-key';

function run(args: string[]) {
  return createProgram().parseAsync(['api-key', 'create', ...args], {
    from: 'user',
  });
}

describe('api-key create', () => {
  let stdout: ReturnType<typeof vi.spyOn>;
  let appDirectory: string;
  const originalCwd = process.cwd();

  beforeEach(() => {
    vi.mocked(api.createProjectApiKey).mockResolvedValue({
      id: 'key-id',
      name: 'CI',
      key: SECRET,
      permissions: ['project:files:read'],
      createdAt: '2026-01-01T00:00:00.000Z',
      lastUsedAt: null,
    });
    stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    appDirectory = fs.mkdtempSync(path.join(tmpdir(), 'gt-api-key-'));
    process.chdir(appDirectory);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    stdout.mockRestore();
    fs.rmSync(appDirectory, { recursive: true, force: true });
  });

  it('creates a key with exactly the requested permissions and prints the secret once', async () => {
    await run([
      '--name',
      'CI',
      '--permission',
      'project:files:read',
      'project:files:write',
      '--permission',
      'project:translations:enqueue',
    ]);

    expect(api.createProjectApiKey).toHaveBeenCalledTimes(1);
    expect(api.createProjectApiKey).toHaveBeenCalledWith('project-id', {
      name: 'CI',
      permissions: [
        'project:files:read',
        'project:files:write',
        'project:translations:enqueue',
      ],
    });
    expect(stdout).toHaveBeenCalledTimes(1);
    expect(stdout).toHaveBeenCalledWith(`${SECRET}\n`);
    // Console diagnostics move to stderr before settings can log anything.
    expect(logger.setConsoleOutput).toHaveBeenCalledWith('stderr');
    expect(
      vi.mocked(logger.setConsoleOutput).mock.invocationCallOrder[0]
    ).toBeLessThan(vi.mocked(generateSettings).mock.invocationCallOrder[0]);
    // The secret never goes through the logger (and so never into a log file).
    for (const call of Object.values(logger)) {
      expect(JSON.stringify(vi.mocked(call).mock.calls)).not.toContain(SECRET);
    }
    expect(fs.readdirSync(appDirectory)).toEqual([]);
  });

  it('honors the resolved project and key settings', async () => {
    await run([
      '--name',
      'CI',
      '--permission',
      'project:files:read',
      '--project-id',
      'flag-project',
      '--api-key',
      'gtx-flag-key',
    ]);

    // A key can be created before the project is set up, so no default locale is required.
    expect(generateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'flag-project',
        apiKey: 'gtx-flag-key',
      }),
      undefined,
      { beforeSetup: true }
    );
  });

  it.each([
    [[], "required option '--name <name>' not specified"],
    [
      ['--name', 'CI'],
      "required option '--permission <permissions...>' not specified",
    ],
    [
      ['--name', '   ', '--permission', 'project:files:read'],
      'The key name cannot be empty. Pass a non-empty value with --name.',
    ],
    [
      ['--name', 'CI', '--permission', 'project:files:read', 'org:admin'],
      /argument 'org:admin' is invalid\. Allowed choices are (?=.*\borg:projects:create\b)(?=.*\bproject:translations:enqueue\b)/,
    ],
    [
      [
        '--name',
        'CI',
        '--permission',
        'project:files:read',
        'org:context:read',
        'project:api_keys:write',
      ],
      'org:context:read, project:api_keys:write can only be granted to organization API keys. Pass --org-id, or remove those permissions.',
    ],
  ])('rejects %j before any request', async (args, message) => {
    await expect(run(args)).rejects.toThrow(message);
    expect(generateSettings).not.toHaveBeenCalled();
    expect(api.createProjectApiKey).not.toHaveBeenCalled();
    expect(stdout).not.toHaveBeenCalled();
  });

  it('creates an org key with --org-id using the signed-in user, not a configured API key', async () => {
    const userTokenProvider = {
      getAccessToken: vi.fn(),
      refreshAccessToken: vi.fn(),
    };
    vi.mocked(generateSettings).mockResolvedValue({
      apiKey: 'gtx-api-key',
      baseUrl: 'https://api.example.com',
      userTokenProvider,
    } as unknown as Settings);
    vi.mocked(api.createOrgApiKey).mockResolvedValue({
      id: 'key-id',
      name: 'CI',
      key: SECRET,
      permissions: ['org:context:read'],
      createdAt: '2026-01-01T00:00:00.000Z',
      lastUsedAt: null,
    });

    await run([
      '--name',
      'CI',
      '--org-id',
      'org-1',
      '--permission',
      'org:context:read',
      'project:files:read',
    ]);

    expect(GeneralTranslation).toHaveBeenCalledTimes(1);
    expect(GeneralTranslation).toHaveBeenCalledWith({
      baseUrl: 'https://api.example.com',
      userTokenProvider,
      localeConfig: {},
    });
    expect(api.createOrgApiKey).toHaveBeenCalledWith('org-1', {
      name: 'CI',
      permissions: ['org:context:read', 'project:files:read'],
    });
    expect(api.createProjectApiKey).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
    expect(stdout).toHaveBeenCalledTimes(1);
    expect(stdout).toHaveBeenCalledWith(`${SECRET}\n`);
  });

  it('requires a project ID before creating a key', async () => {
    vi.mocked(generateSettings).mockResolvedValue({
      apiKey: 'gtx-api-key',
    } as Settings);

    await expect(
      run(['--name', 'CI', '--permission', 'project:files:read'])
    ).rejects.toThrow('exit 1');
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(api.createProjectApiKey).not.toHaveBeenCalled();
    expect(stdout).not.toHaveBeenCalled();
  });

  it('formats API failures and prints nothing to stdout', async () => {
    vi.mocked(api.createProjectApiKey).mockRejectedValue(
      new Error('Insufficient permissions')
    );

    await expect(
      run(['--name', 'CI', '--permission', 'project:write'])
    ).rejects.toThrow(
      /Failed to create the API key[\s\S]*Insufficient permissions/
    );
    expect(stdout).not.toHaveBeenCalled();
    expect(fs.readdirSync(appDirectory)).toEqual([]);
  });

  it('surfaces a login problem as-is instead of falling back', async () => {
    vi.mocked(api.createProjectApiKey).mockRejectedValue(
      new UserAuthError('login_required', 'Sign in first', 'Run `gt login`')
    );

    await expect(
      run(['--name', 'CI', '--permission', 'project:write'])
    ).rejects.toThrow(/Sign in first/);
    expect(stdout).not.toHaveBeenCalled();
  });
});

describe('project commands', () => {
  it('creates a project in the requested organization without a project ID', async () => {
    vi.mocked(generateSettings).mockResolvedValue({
      apiKey: 'gtx-organization-key',
    } as Settings);
    vi.mocked(api.createProject).mockResolvedValue({
      id: 'new-project-id',
      name: 'Project',
      orgId: 'org-id',
      defaultLocale: 'en',
      currentLocales: [],
      autoApprove: false,
      cdnEnabled: false,
    });

    await createProgram().parseAsync(
      [
        'project',
        'create',
        '--org-id',
        'org-id',
        '--name',
        'Project',
        '--default-locale',
        'en',
        '--cdn-enabled',
      ],
      { from: 'user' }
    );

    expect(api.createProject).toHaveBeenCalledWith('org-id', {
      name: 'Project',
      defaultLocale: 'en',
      cdnEnabled: true,
    });
    expect(logger.info).toHaveBeenCalledWith(
      'Created Project (new-project-id)'
    );
  });

  it('requires an organization ID before creating a project', async () => {
    await expect(
      createProgram().parseAsync(
        ['project', 'create', '--name', 'Project', '--default-locale', 'en'],
        { from: 'user' }
      )
    ).rejects.toThrow("required option '--org-id <orgId>' not specified");
    expect(generateSettings).not.toHaveBeenCalled();
    expect(api.createProject).not.toHaveBeenCalled();
  });

  it('explains that a project API key cannot create projects before any request', async () => {
    vi.mocked(generateSettings).mockResolvedValue({
      apiKey: 'gtx-api-project-key',
    } as Settings);

    await expect(
      createProgram().parseAsync(
        [
          'project',
          'create',
          '--org-id',
          'org-id',
          '--name',
          'Project',
          '--default-locale',
          'en',
        ],
        { from: 'user' }
      )
    ).rejects.toThrow(
      /project API key, which cannot create projects[\s\S]*Organization API key with org:projects:create[\s\S]*sign in/
    );
    expect(api.createProject).not.toHaveBeenCalled();
  });

  it('reports the created project ID when indexing fails', async () => {
    vi.mocked(generateSettings).mockResolvedValue({
      apiKey: 'gtx-organization-key',
    } as Settings);
    api.createProject.mockRejectedValue(
      ApiError.fromResponse(
        { code: 'project_created_indexing_failed', projectId: 'prj_created' },
        new Response(null, { status: 500 })
      )
    );
    await expect(
      createProgram().parseAsync(
        [
          'project',
          'create',
          '--org-id',
          'org-id',
          '--name',
          'Project',
          '--default-locale',
          'en',
        ],
        { from: 'user' }
      )
    ).rejects.toThrow(/created[\s\S]*indexing[\s\S]*prj_created/i);
  });

  it('formats project creation failures instead of leaking a rejection', async () => {
    // Organization keys create the project before a project ID exists.
    vi.mocked(generateSettings).mockResolvedValue({
      apiKey: 'gtx-organization-key',
    } as Settings);
    vi.mocked(api.createProject).mockRejectedValue(
      new Error('upstream denied')
    );

    await expect(
      createProgram().parseAsync(
        [
          'project',
          'create',
          '--org-id',
          'org-id',
          '--name',
          'Project',
          '--default-locale',
          'en',
        ],
        { from: 'user' }
      )
    ).rejects.toThrow(/Failed to create the project[\s\S]*upstream denied/);
  });

  it.each(['processing', 'not_found'] as const)(
    'prints the %s status of a project setup job',
    async (status) => {
      vi.mocked(api.queryJobs).mockResolvedValue({
        results: [{ id: 'job-id', status }],
      });

      await createProgram().parseAsync(['project', 'status', 'job-id'], {
        from: 'user',
      });

      expect(api.queryJobs).toHaveBeenCalledWith(['job-id']);
      expect(logger.info).toHaveBeenCalledWith(status);
    }
  );

  it('formats project status failures instead of leaking a rejection', async () => {
    vi.mocked(api.queryJobs).mockRejectedValue(new Error('status unavailable'));

    await expect(
      createProgram().parseAsync(['project', 'status', 'job-id'], {
        from: 'user',
      })
    ).rejects.toThrow(
      /Failed to check the project setup status[\s\S]*status unavailable/
    );
  });
});

const verificationUri = 'https://auth.example/device';
const verificationUriComplete = `${verificationUri}?user_code=ABCD-EFGH`;

describe('login device prompt', () => {
  it.each([true, false])(
    'prints the prefilled URL when browser=%s',
    async (browser) => {
      vi.mocked(login).mockImplementation(async (options) => {
        options.onDeviceCode?.({
          userCode: 'ABCD-EFGH',
          verificationUri,
          verificationUriComplete,
        });
      });
      await createProgram().parseAsync(
        browser ? ['login'] : ['login', '--no-browser'],
        {
          from: 'user',
        }
      );
      expect(login).toHaveBeenCalledWith(
        expect.objectContaining({ noBrowser: !browser })
      );
      expect(logger.message).toHaveBeenCalledWith(
        expect.stringContaining(`\n${chalk.cyan(verificationUriComplete)}\n`)
      );
      expect(logger.message).not.toHaveBeenCalledWith(
        expect.stringContaining('confirm the code')
      );
      expect(logger.message).not.toHaveBeenCalledWith(
        expect.stringContaining('Opening your browser')
      );
      expect(logger.message).toHaveBeenCalledWith(
        expect.stringContaining('Waiting for authentication...')
      );
      expect(logger.endCommand).toHaveBeenCalledWith('You are now signed in.');
    }
  );

  it('falls back to the plain URL and code when no prefilled URL is supplied', async () => {
    vi.mocked(login).mockImplementation(async (options) => {
      options.onDeviceCode?.({ userCode: 'ABCD-EFGH', verificationUri });
    });
    await createProgram().parseAsync(['login', '--no-browser'], {
      from: 'user',
    });
    expect(logger.message).toHaveBeenCalledWith(
      expect.stringContaining(`\n${chalk.cyan(verificationUri)}\n`)
    );
    expect(logger.message).toHaveBeenCalledWith(
      expect.stringContaining('enter the code')
    );
    expect(logger.message).toHaveBeenCalledWith(
      expect.stringContaining('ABCD-EFGH')
    );
  });

  it('signs in to the baseUrl of an explicit --config', async () => {
    const dir = fs.mkdtempSync(path.join(tmpdir(), 'gt-login-config-'));
    const configPath = path.join(dir, 'gt.config.json');
    fs.writeFileSync(
      configPath,
      JSON.stringify({ baseUrl: 'https://api.example' })
    );
    try {
      await createProgram().parseAsync(['login', '--config', configPath], {
        from: 'user',
      });
      expect(login).toHaveBeenCalledWith(
        expect.objectContaining({ baseUrl: 'https://api.example' })
      );
      expect(resolveConfig).not.toHaveBeenCalled();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('signs in to GT_API_URL over the configured base URL', async () => {
    vi.stubEnv('GT_API_URL', 'https://staging.example');
    vi.mocked(resolveConfig).mockReturnValueOnce({
      config: { baseUrl: 'https://api.example' },
    } as never);
    try {
      await createProgram().parseAsync(['login'], { from: 'user' });
      expect(login).toHaveBeenCalledWith(
        expect.objectContaining({ baseUrl: 'https://staging.example' })
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('gt download', () => {
  const settings = { stageTranslations: true, files: {} };

  function createProgram(): Command {
    const program = new Command();
    new BaseCLI(program, 'gt-react').init();
    return program;
  }

  beforeEach(() => {
    vi.mocked(generateSettings).mockResolvedValue(settings as never);
  });

  it('postprocesses the files it downloaded, like translate does', async () => {
    const downloaded = new Set(['docs/es/index.mdx']);
    vi.mocked(getNeedsPostprocessing).mockReturnValue(downloaded);

    await createProgram().parseAsync(['download'], { from: 'user' });

    expect(handleDownload).toHaveBeenCalledOnce();
    expect(postProcessTranslations).toHaveBeenCalledWith(settings, downloaded);
    expect(splitMintlifyLanguageRefs).toHaveBeenCalledWith(settings);
    expect(mirrorAssetsToLocales).toHaveBeenCalledWith(settings);
    expect(displayTranslateSummary).toHaveBeenCalledOnce();
    expect(clearDownloaded).toHaveBeenCalledOnce();
  });

  it('skips postprocessing when nothing was downloaded', async () => {
    vi.mocked(getNeedsPostprocessing).mockReturnValue(new Set());

    await createProgram().parseAsync(['download'], { from: 'user' });

    expect(handleDownload).toHaveBeenCalledOnce();
    expect(postProcessTranslations).not.toHaveBeenCalled();
    expect(mirrorAssetsToLocales).toHaveBeenCalledWith(settings);
  });
});

describe('gt generate', () => {
  const upToDate = 'Translation files are up to date.';
  let root: string;
  const saveExtractionCache = vi.fn();
  const file = (locale: string) => path.join(root, `${locale}.json`);
  const read = (locale: string) =>
    JSON.parse(fs.readFileSync(file(locale), 'utf8'));

  function setSource(source: Record<string, unknown>, skipped: string[] = []) {
    vi.mocked(aggregateInlineTranslations).mockImplementation(
      async (_options, _settings, _library, skippedFiles) => {
        skippedFiles?.push(...skipped);
        return {
          updates: Object.entries(source).map(([hash, content]) => ({
            source: content,
            metadata: { hash },
          })) as never,
          saveExtractionCache,
        };
      }
    );
  }

  function useOutput(output: string) {
    vi.mocked(generateSettings).mockResolvedValue({
      defaultLocale: 'en',
      locales: ['de'],
      files: { placeholderPaths: { gt: path.join(root, output) } },
    } as never);
  }

  function generate(...flags: string[]) {
    const program = new Command();
    new InlineCLI(program, 'gt-react').init();
    return program.parseAsync(['generate', ...flags], { from: 'user' });
  }

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(tmpdir(), 'gt-generate-'));
    useOutput('[locale].json');
    setSource({ a: 'Save' });
    await generate();
    fs.writeFileSync(file('de'), JSON.stringify({ a: 'Speichern' }));
    vi.mocked(logger.step).mockClear();
    saveExtractionCache.mockClear();
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("scans with the source locale's translation file, which gives the content of cached entries", async () => {
    await generate('--extraction-cache');

    expect(aggregateInlineTranslations).toHaveBeenLastCalledWith(
      expect.objectContaining({ extractionCache: true }),
      expect.anything(),
      'gt-react',
      [],
      file('en')
    );
  });

  it('generates and checks only the source, leaving absent and unreadable targets alone', async () => {
    setSource({ b: 'Cancel' });
    fs.rmSync(file('de'));
    await generate('--source-only');
    expect(read('en')).toEqual({ b: 'Cancel' });
    expect(fs.readdirSync(root)).toEqual(['en.json']);

    fs.writeFileSync(file('de'), 'unreadable');
    await generate('--source-only', '--check');
    expect(fs.readFileSync(file('de'), 'utf8')).toBe('unreadable');
  });

  it('requires --source-only for --metadata before scanning', async () => {
    vi.mocked(aggregateInlineTranslations).mockClear();
    await expect(generate('--metadata')).rejects.toThrow('--source-only');
    expect(aggregateInlineTranslations).not.toHaveBeenCalled();
  });

  it('checks the companion independently and previews both outputs without writing', async () => {
    const flags = ['--source-only', '--metadata'];
    await expect(generate(...flags, '--check')).rejects.toThrow('exit 1');
    expect(logger.error).toHaveBeenCalledWith(
      outdatedTranslationFilesError(
        [path.relative(process.cwd(), file('en.metadata'))],
        'gt generate --source-only --metadata'
      )
    );
    setSource({ a: 'New' });
    await generate(...flags, '--dry-run');
    expect(logger.step).toHaveBeenCalledWith(
      'Dry run. Would write: ' +
        ['en', 'en.metadata']
          .map((locale) => path.relative(process.cwd(), file(locale)))
          .join(', ')
    );
    expect(read('en')).toEqual({ a: 'Save' });
    expect(fs.existsSync(file('en.metadata'))).toBe(false);
  });

  it.each(['skipped', 'shared', 'linked', 'malformed'])(
    'writes neither source output with a %s file',
    async (problem) => {
      const companion = file('en.metadata');
      fs.writeFileSync(companion, problem === 'malformed' ? '[' : '{}');
      setSource({ changed: 'New' }, problem === 'skipped' ? ['src/b.ts'] : []);
      if (problem === 'shared') useOutput('en.json');
      if (problem === 'linked') {
        fs.rmSync(companion);
        fs.symlinkSync(file('de'), companion);
      }
      const before = fs.readFileSync(companion, 'utf8');
      await expect(
        generate('--source-only', '--metadata', '--ignore-errors')
      ).rejects.toThrow('Nothing was written');
      expect(read('en')).toEqual({ a: 'Save' });
      expect(fs.readFileSync(companion, 'utf8')).toBe(before);
    }
  );

  it('leaves a target hard-linked to the source untouched with --source-only', async () => {
    fs.rmSync(file('en'));
    fs.linkSync(file('de'), file('en'));
    const before = fs.readFileSync(file('de'), 'utf8');
    await expect(generate('--source-only')).rejects.toThrow(
      'Nothing was written'
    );
    expect(fs.readFileSync(file('de'), 'utf8')).toBe(before);
  });

  it('protects mapped locale files from the companion output', async () => {
    for (const locale of ['en', 'de']) fs.mkdirSync(path.join(root, locale));
    const target = file('de/en.metadata');
    const saved = '{"hello":"Hallo"}';
    fs.writeFileSync(target, saved);
    vi.mocked(generateSettings).mockResolvedValue({
      defaultLocale: 'en',
      locales: ['de'],
      files: {
        resolvedPaths: { json: [file('en/en.metadata')] },
        placeholderPaths: {
          gt: file('de/[locale]'),
          json: [file('[locale]/en.metadata')],
        },
        transformPaths: {},
        transformFormats: {},
      },
    } as Settings);
    await expect(generate('--source-only', '--metadata')).rejects.toThrow(
      'Nothing was written'
    );
    expect(fs.readFileSync(target, 'utf8')).toBe(saved);
    expect(fs.existsSync(file('de/en'))).toBe(false);
  });

  it('detects linked locales before creating a missing output directory', async () => {
    fs.mkdirSync(path.join(root, 'en'));
    fs.symlinkSync(path.join(root, 'en'), path.join(root, 'de'), 'junction');
    useOutput('[locale]/nested/lang.json');
    await expect(generate('--source-only')).rejects.toThrow(
      'Nothing was written'
    );
    expect(fs.existsSync(path.join(root, 'en/nested'))).toBe(false);
  });

  async function useInlineFiles(src: string[]) {
    const stage = await vi.importActual<
      typeof import('../../translation/stage.js')
    >('../../translation/stage.js');
    vi.mocked(aggregateInlineTranslations).mockImplementation(
      stage.aggregateInlineTranslations
    );
    vi.mocked(generateSettings).mockResolvedValue({
      defaultLocale: 'en',
      locales: ['de'],
      src,
      files: {
        placeholderPaths: { gt: file('[locale]') },
        gtJson: { parsingFlags: { includeSourceCodeContext: true } },
      },
      parsingOptions: { conditionNames: [] },
    } as Settings);
  }

  it.each([
    ['strong', 'em'],
    ['em', 'strong'],
  ])(
    'uses the same rich JSX as ordinary generation when %s precedes %s',
    async (first, second) => {
      const page = path.join(root, 'page.tsx');
      const button = (tag: string) =>
        `<T id="press.${tag}">Press <${tag}>Now</${tag}></T>`;
      fs.writeFileSync(
        page,
        `import { T } from 'gt-react'; const page = <>${button(first)}${button(second)}</>;`
      );
      await useInlineFiles([page]);
      await generate();
      const source = read('en');
      expect(Object.values(source)).toEqual([
        ['Press ', { t: first, i: 1, c: 'Now' }],
      ]);
      for (const flags of [[], ['--metadata']]) {
        fs.rmSync(file('en'));
        await generate('--source-only', ...flags);
        expect(read('en')).toEqual(source);
      }
      const filePaths = [
        path.relative(process.cwd(), page).split(path.sep).join('/'),
      ];
      expect(Object.keys(read('en.metadata'))).toEqual(Object.keys(source));
      expect(Object.values(read('en.metadata'))).toEqual([
        [
          { dataFormat: 'JSX', id: 'press.em', filePaths },
          { dataFormat: 'JSX', id: 'press.strong', filePaths },
        ],
      ]);
    }
  );

  it('rejects scan warnings before writing or accepting a partial source catalog', async () => {
    const page = path.join(root, 'page.ts');
    const write = (extra: string) =>
      fs.writeFileSync(
        page,
        `import { msg } from 'gt-react'; msg('Hello'); ${extra}`
      );
    const flags = ['--source-only', '--metadata'];
    await useInlineFiles([page]);
    write("msg('World');");
    await generate(...flags);
    const full = [read('en'), read('en.metadata')];
    write('msg(label);');
    await expect(generate('--source-only')).rejects.toThrow('scan warnings');
    await expect(generate(...flags, '--ignore-errors')).rejects.toThrow(
      'scan warnings'
    );
    expect([read('en'), read('en.metadata')]).toEqual(full);

    write('');
    await generate(...flags);
    write('msg(label);');
    await expect(generate(...flags, '--check')).rejects.toThrow(
      'scan warnings'
    );
    await generate();
    expect(Object.values(read('en'))).toEqual(['Hello']);
  });

  it('writes Python occurrence paths relative to the working directory', async () => {
    const original = process.cwd();
    try {
      process.chdir(root);
      fs.writeFileSync(
        'app.py',
        'from gt_flask import t\nt("Save", _id="nav")\n'
      );
      await useInlineFiles(['app.py']);
      const program = new Command();
      new InlineCLI(program, 'gt-flask').init();
      await program.parseAsync(['generate', '--source-only', '--metadata'], {
        from: 'user',
      });
      expect(Object.values(read('en.metadata'))).toEqual([
        { dataFormat: 'ICU', id: 'nav', filePaths: ['app.py'] },
      ]);
    } finally {
      process.chdir(original);
    }
  });

  it('keeps every JSX occurrence with its own paths and exports only translator metadata', async () => {
    const first = path.join(root, 'first.tsx');
    const second = path.join(root, 'second.tsx');
    fs.writeFileSync(
      first,
      `
      import { T, useGT, msg } from 'gt-react';
      const label = msg({ maxChars: 16 })\`Hello\`;
      function Page() {
        const t = useGT();
        const title = t({ context: 'Heading' })\`Dashboard\`;
        return <><T id="z">Save</T><T id="close" requiresReview context="Menu" maxChars={8}>Close</T></>;
      }
    `
    );
    fs.writeFileSync(
      second,
      'import { T } from "gt-react"; const button = <><T id="a">Save</T><T id="z">Save</T></>;'
    );
    const src = [first, second];
    await useInlineFiles(src);
    await generate();
    const source = read('en');
    const hashes = Object.fromEntries(
      Object.entries(source).map(([hash, text]) => [String(text), hash])
    );
    const paths = (name: string) => [
      path.relative(process.cwd(), name).split(path.sep).join('/'),
    ];
    const flags = ['--source-only', '--metadata'];
    await generate(...flags);
    expect(read('en')).toEqual(source);
    expect(read('en.metadata')).toEqual({
      [hashes.Save!]: [
        { dataFormat: 'JSX', id: 'a', filePaths: paths(second) },
        { dataFormat: 'JSX', id: 'z', filePaths: paths(first) },
        { dataFormat: 'JSX', id: 'z', filePaths: paths(second) },
      ],
      [hashes.Close!]: {
        dataFormat: 'JSX',
        id: 'close',
        context: 'Menu',
        maxChars: 8,
        filePaths: paths(first),
      },
      [hashes.Dashboard!]: {
        dataFormat: 'MESSAGE_TREE',
        context: 'Heading',
        filePaths: paths(first),
      },
      [hashes.Hello!]: {
        dataFormat: 'MESSAGE_TREE',
        maxChars: 16,
        filePaths: paths(first),
      },
    });
    src.reverse();
    await generate(...flags, '--check');
    fs.writeFileSync(
      second,
      'import { T } from "gt-react"; const broken = <T>'
    );
    await expect(generate(...flags, '--ignore-errors')).rejects.toThrow(
      'source scan failed'
    );
    expect(read('en')).toEqual(source);
  });

  it('passes --check when no translation file would change', async () => {
    await generate('--check');

    expect(logger.step).toHaveBeenCalledExactlyOnceWith(upToDate);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('fails --check when the config names no file to check', async () => {
    vi.mocked(generateSettings).mockResolvedValue({
      defaultLocale: 'en',
      locales: ['de'],
      files: { placeholderPaths: {} },
    } as never);

    await expect(generate('--check')).rejects.toThrow('exit 1');
    expect(logger.error).toHaveBeenCalledExactlyOnceWith(noFilesError);
  });

  it.each([
    ['--check', 'exit 1'],
    ['--dry-run', undefined],
  ])(
    'writes nothing with %s when the source has changed',
    async (flag, exit) => {
      setSource({ a: 'Save', b: 'Cancel' });

      const paths = ['en', 'de'].map((locale) =>
        path.relative(process.cwd(), file(locale))
      );

      if (exit) {
        await expect(generate(flag)).rejects.toThrow(exit);
        expect(logger.error).toHaveBeenCalledExactlyOnceWith(
          outdatedTranslationFilesError(paths)
        );
      } else {
        await generate(flag);
        expect(logger.step).toHaveBeenCalledExactlyOnceWith(
          `Dry run. Would write: ${paths.join(', ')}`
        );
      }
      expect(read('en')).toEqual({ a: 'Save' });
      expect(read('de')).toEqual({ a: 'Speichern' });
    }
  );

  it.each([[[]], [['--check']]])(
    'saves the extraction cache once generate %j succeeds',
    async (flags) => {
      await generate(...flags);
      expect(saveExtractionCache).toHaveBeenCalledOnce();
    }
  );

  it('keeps the translation of a message whose source is empty', async () => {
    setSource({ a: 'Save', b: '' });
    await generate();
    fs.writeFileSync(file('de'), JSON.stringify({ a: 'Speichern', b: 'Leer' }));

    await generate();

    expect(read('de')).toEqual({ a: 'Speichern', b: 'Leer' });
  });

  it('keeps the translations of a source file it could not scan, unless told to ignore errors', async () => {
    const translated = { a: 'Speichern', b: 'Abbrechen' };
    setSource({ a: 'Save', b: 'Cancel' });
    await generate();
    fs.writeFileSync(file('de'), JSON.stringify(translated));
    // As when the file that holds b has a syntax error, and is both scanned and followed into.
    setSource({ a: 'Save' }, ['src/b.ts', 'src/b.ts']);

    await generate();

    expect(read('en')).toEqual({ a: 'Save', b: 'Cancel' });
    expect(read('de')).toEqual(translated);
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
      skippedSourceFilesWarning([path.join('src', 'b.ts')])
    );

    await generate('--ignore-errors');

    expect(read('en')).toEqual({ a: 'Save' });
    expect(read('de')).toEqual({ a: 'Speichern' });
  });

  it('fails --check when a source file could not be scanned, even with current translation files', async () => {
    setSource({ a: 'Save' }, ['src/b.ts']);

    await expect(generate('--check')).rejects.toThrow('exit 1');

    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      skippedSourceFilesCheckError([path.join('src', 'b.ts')])
    );
    expect(logger.step).not.toHaveBeenCalled();
  });

  it('checks against the source files it could scan, with --check --ignore-errors', async () => {
    // A message only in the locale file, which a skipped source file could hold.
    fs.writeFileSync(file('de'), JSON.stringify({ a: 'Speichern', b: 'Alt' }));
    setSource({ a: 'Save' }, ['src/b.ts']);

    await expect(generate('--check', '--ignore-errors')).rejects.toThrow(
      'exit 1'
    );

    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      outdatedTranslationFilesError([path.relative(process.cwd(), file('de'))])
    );

    fs.writeFileSync(file('de'), JSON.stringify({ a: 'Speichern' }));
    await generate('--check', '--ignore-errors');

    expect(logger.step).toHaveBeenCalledExactlyOnceWith(upToDate);
  });

  it('gives a new locale file every kept message, when a source file could not be scanned', async () => {
    setSource({ a: 'Save', b: 'Cancel' });
    await generate();
    fs.rmSync(file('de'));
    setSource({ a: 'Save' }, ['src/b.ts']);

    await generate();

    expect(read('de')).toEqual({ a: 'Save', b: 'Cancel' });
  });

  it('refuses to generate over a source file that is not valid JSON, when a source file could not be scanned', async () => {
    const broken = '{ "a": "Save", "b": "Cancel", }';
    fs.writeFileSync(file('en'), broken);
    setSource({ a: 'Save' }, ['src/b.ts']);

    await expect(generate()).rejects.toThrow('exit 1');

    expect(fs.readFileSync(file('en'), 'utf8')).toBe(broken);
    expect(vi.mocked(logger.error).mock.calls.flat().join('\n')).toContain(
      path.relative(process.cwd(), file('en'))
    );
  });

  it('passes --check after generating content that equals the saved file only as JSON', async () => {
    // As the Svelte extractor builds a branch map: no prototype, an undefined entry.
    const branches = Object.assign(Object.create(null), {
      one: 'One item',
      other: undefined,
    });
    setSource({ a: 'Save', b: [{ b: branches }] });
    await generate();
    vi.mocked(logger.step).mockClear();

    await generate('--check');

    expect(logger.step).toHaveBeenCalledExactlyOnceWith(upToDate);
  });

  it('leaves alone a file whose content is current, and says so under --dry-run', async () => {
    const compact = fs.readFileSync(file('de'), 'utf8');

    await generate('--dry-run');
    expect(logger.step).toHaveBeenCalledExactlyOnceWith(upToDate);
    await generate();

    expect(fs.readFileSync(file('de'), 'utf8')).toBe(compact);
  });

  it('keeps the saved key order, and puts a new message after the one before it in the scan', async () => {
    setSource({ a: 'Save', b: 'Cancel', c: 'Close' });
    await generate();
    fs.writeFileSync(
      file('de'),
      JSON.stringify({ a: 'Speichern', b: 'Abbrechen', c: 'Schließen' })
    );
    // As when another operating system lists the source files in a different order.
    setSource({ s: 'Start', c: 'Close', n: 'New', a: 'Save' });

    await generate();

    expect(Object.entries(read('en'))).toEqual([
      ['s', 'Start'],
      ['a', 'Save'],
      ['c', 'Close'],
      ['n', 'New'],
    ]);
    expect(Object.entries(read('de'))).toEqual([
      ['s', 'Start'],
      ['a', 'Speichern'],
      ['c', 'Schließen'],
      ['n', 'New'],
    ]);
  });

  it('puts a new message after the one before it in the scan, when a source file could not be scanned', async () => {
    setSource({ a: 'Save', b: 'Cancel' });
    await generate();
    setSource({ a: 'Save', n: 'New', b: 'Cancel' }, ['src/x.ts']);

    await generate();

    expect(Object.keys(read('en'))).toEqual(['a', 'n', 'b']);
    expect(Object.keys(read('de'))).toEqual(['a', 'n', 'b']);
  });

  it('refuses to generate over a locale file that is not valid JSON', async () => {
    const broken = '{ "a": "Speichern", }';
    fs.writeFileSync(file('de'), broken);

    await expect(generate()).rejects.toThrow('exit 1');

    expect(saveExtractionCache).not.toHaveBeenCalled();
    expect(fs.readFileSync(file('de'), 'utf8')).toBe(broken);
    expect(vi.mocked(logger.error).mock.calls.flat().join('\n')).toContain(
      path.relative(process.cwd(), file('de'))
    );
  });

  it('writes the source once when every locale resolves to its file', async () => {
    useOutput('shared.json');
    fs.writeFileSync(path.join(root, 'shared.json'), '{"a":"Old"}');

    await generate();

    expect(
      JSON.parse(fs.readFileSync(path.join(root, 'shared.json'), 'utf8'))
    ).toEqual({ a: 'Save' });
    vi.mocked(logger.step).mockClear();
    await generate('--check');
    expect(logger.step).toHaveBeenCalledExactlyOnceWith(upToDate);
  });
});
