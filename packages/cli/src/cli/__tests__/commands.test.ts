import chalk from 'chalk';
import { Command } from 'commander';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';
import type { Settings } from '../../types/index.js';

// Every command here runs through the real Commander program; settings, the
// API client, sign-in and console output are mocked.
vi.mock('../../config/generateSettings.js', () => ({
  generateSettings: vi.fn(),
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

import { GeneralTranslation, type Updates } from 'generaltranslation';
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
      /argument 'org:admin' is invalid\. Allowed choices are org:projects:create, .*project:translations:enqueue\./,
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

function createGenerateProject() {
  const root = fs.mkdtempSync(path.join(tmpdir(), 'gt-generate-'));
  onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function generate(...flags: string[]) {
  const program = new Command();
  new InlineCLI(program, 'gt-react').init();
  return program.parseAsync(['generate', ...flags], { from: 'user' });
}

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

  beforeEach(async () => {
    root = createGenerateProject();
    useOutput('[locale].json');
    setSource({ a: 'Save' });
    await generate();
    fs.writeFileSync(file('de'), JSON.stringify({ a: 'Speichern' }));
    vi.mocked(logger.step).mockClear();
    saveExtractionCache.mockClear();
  });

  it("scans with the source locale's translation file, which gives the content of cached entries", async () => {
    await generate('--extraction-cache');

    expect(aggregateInlineTranslations).toHaveBeenLastCalledWith(
      expect.objectContaining({ extractionCache: true }),
      expect.anything(),
      'gt-react',
      [],
      file('en'),
      undefined
    );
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

const updates: Updates = [
  {
    dataFormat: 'JSX',
    source: 'Welcome back',
    metadata: {
      hash: 'welcome-hash',
      id: 'home.welcome',
      context: 'greeting on the home page',
      maxChars: 20,
      filePaths: ['src/b.tsx', path.resolve('src/a.tsx'), 'src/a.tsx'],
      sourceCode: { [path.resolve('src/a.tsx')]: [] },
    },
  },
  {
    dataFormat: 'ICU',
    source: 'Save',
    metadata: { hash: 'save-hash', requiresReview: true },
  },
  {
    dataFormat: 'ICU',
    source: 'Cancel',
    metadata: { hash: 'cancel-hash', id: 'nav.cancel', requiresReview: false },
  },
  {
    dataFormat: 'ICU',
    source: 'Cancel',
    metadata: {
      hash: 'cancel-hash',
      id: 'modal.cancel',
      filePaths: [path.resolve('src/modal.tsx')],
      sourceCode: {
        [path.resolve('src/modal.tsx')]: [
          { before: '', target: 'Cancel', after: '' },
        ],
      },
    },
  },
  { dataFormat: 'ICU', source: 'No hash', metadata: {} },
];

describe('gt generate with --source-only and --metadata', () => {
  let projectRoot: string;
  const sourceCatalog = {
    'welcome-hash': 'Welcome back',
    'save-hash': 'Save',
    'cancel-hash': 'Cancel',
  };
  const read = (file: string) =>
    JSON.parse(fs.readFileSync(path.join(projectRoot, file), 'utf8'));
  beforeEach(() => {
    projectRoot = createGenerateProject();
    fs.mkdirSync(path.join(projectRoot, 'translations'));
    fs.writeFileSync(
      path.join(projectRoot, 'translations/fr.json'),
      JSON.stringify({ 'welcome-hash': 'Bon retour', stale: 'Ancien' })
    );
    vi.mocked(generateSettings).mockResolvedValue({
      defaultLocale: 'en',
      locales: ['en', 'fr'],
      files: {
        resolvedPaths: {},
        placeholderPaths: {
          gt: path.join(projectRoot, 'translations/[locale].json'),
        },
      },
    } as unknown as Settings);
    mockEntries(updates);
  });

  function mockEntries(entries: Updates, skipped: string[] = []) {
    vi.mocked(aggregateInlineTranslations).mockImplementation(
      async (
        _options,
        _settings,
        _library,
        skippedFiles,
        _source,
        sourceMetadata
      ) => {
        skippedFiles?.push(...skipped);
        for (const { metadata } of entries) sourceMetadata?.record(metadata);
        return {
          updates: structuredClone(entries),
          saveExtractionCache: vi.fn(),
        };
      }
    );
  }

  it('fills target locale files with source entries by default', async () => {
    await generate();

    expect(read('translations/en.json')).toEqual(sourceCatalog);
    expect(read('translations/fr.json')).toEqual({
      ...sourceCatalog,
      'welcome-hash': 'Bon retour',
    });
  });

  it('leaves target locale files unchanged with --source-only', async () => {
    const target = fs.readFileSync(
      path.join(projectRoot, 'translations/fr.json'),
      'utf8'
    );

    await generate('--source-only');

    expect(read('translations/en.json')).toEqual(sourceCatalog);
    expect(
      fs.readFileSync(path.join(projectRoot, 'translations/fr.json'), 'utf8')
    ).toBe(target);
  });

  it('writes entry metadata keyed by source hash with --metadata', async () => {
    const metadataPath = path.join(projectRoot, 'out/metadata.json');

    await generate('--source-only', '--metadata', metadataPath);

    expect(read('out/metadata.json')).toEqual({
      'welcome-hash': {
        dataFormat: 'JSX',
        id: 'home.welcome',
        context: 'greeting on the home page',
        maxChars: 20,
        filePaths: ['src/a.tsx', 'src/b.tsx'],
        sourceCode: { 'src/a.tsx': [] },
      },
      'save-hash': { dataFormat: 'ICU', requiresReview: true },
      'cancel-hash': {
        dataFormat: 'ICU',
        id: 'modal.cancel',
        ids: ['modal.cancel', 'nav.cancel'],
        filePaths: ['src/modal.tsx'],
        sourceCode: {
          'src/modal.tsx': [{ before: '', target: 'Cancel', after: '' }],
        },
      },
    });
    expect(Object.keys(read('out/metadata.json'))).toEqual(
      Object.keys(read('translations/en.json'))
    );
  });

  it('writes metadata next to the source file when --metadata has no path', async () => {
    await generate('--source-only', '--metadata');

    expect(Object.keys(read('translations/en.metadata.json'))).toEqual(
      Object.keys(sourceCatalog)
    );
  });

  it('includes metadata in --check and --dry-run while ignoring target contents with --source-only', async () => {
    const target = path.join(projectRoot, 'translations/fr.json');
    const metadata = path.join(projectRoot, 'translations/en.metadata.json');
    fs.writeFileSync(target, 'unreadable');
    await generate('--source-only');
    await generate('--source-only', '--metadata', '--dry-run');
    expect(fs.existsSync(metadata)).toBe(false);

    await generate('--source-only', '--metadata');
    await generate('--source-only', '--metadata', '--check');
    fs.writeFileSync(metadata, '{}');
    await expect(
      generate('--source-only', '--metadata', '--check')
    ).rejects.toThrow('exit 1');
    expect(read('translations/en.metadata.json')).toEqual({});
    expect(fs.readFileSync(target, 'utf8')).toBe('unreadable');
  });

  it('retains saved metadata on a partial scan and prunes it with --ignore-errors', async () => {
    await generate('--metadata');
    expect(read('translations/fr.json')).toEqual({
      ...sourceCatalog,
      'welcome-hash': 'Bon retour',
    });
    const saved = read('translations/en.metadata.json');
    mockEntries(updates.slice(1), ['src/a.tsx']);

    await generate('--source-only', '--metadata');
    expect(read('translations/en.metadata.json')).toEqual(saved);
    await generate('--source-only', '--metadata', '--ignore-errors');
    expect(read('translations/en.metadata.json')).toEqual({
      'save-hash': saved['save-hash'],
      'cancel-hash': saved['cancel-hash'],
    });
  });

  it('rejects unreadable metadata before writing any catalogs', async () => {
    fs.writeFileSync(
      path.join(projectRoot, 'translations/en.metadata.json'),
      '{'
    );
    await expect(generate('--metadata')).rejects.toThrow('exit 1');
    expect(fs.existsSync(path.join(projectRoot, 'translations/en.json'))).toBe(
      false
    );
    expect(read('translations/fr.json')).toEqual({
      'welcome-hash': 'Bon retour',
      stale: 'Ancien',
    });
  });

  it('refuses to write a source file hard-linked to a skipped target', async () => {
    const target = path.join(projectRoot, 'translations/fr.json');
    const source = path.join(projectRoot, 'translations/en.json');
    const saved = fs.readFileSync(target, 'utf8');
    fs.linkSync(target, source);
    await expect(generate('--source-only')).rejects.toThrow(
      'without changing a target locale file'
    );
    expect(aggregateInlineTranslations).not.toHaveBeenCalled();
    expect(fs.readFileSync(target, 'utf8')).toBe(saved);
  });

  describe('rejects a --metadata path that is a locale file', () => {
    const originalCwd = process.cwd();
    beforeEach(() => process.chdir(projectRoot));
    afterEach(() => process.chdir(originalCwd));
    const link = (target: string, alias: string) =>
      fs.symlinkSync(path.resolve(target), path.resolve(alias), 'junction');
    const french = '{"welcome-hash":"Bon retour","stale":"Ancien"}';
    const expectRejectedBeforeWriting = async (...args: string[]) => {
      await expect(generate(...args)).rejects.toThrow(
        '--metadata path conflicts with a locale file'
      );
      expect(aggregateInlineTranslations).not.toHaveBeenCalled();
      expect(fs.existsSync('translations/en.json')).toBe(false);
    };

    it.each([
      ['the target file', 'translations/fr.json', () => {}],
      ['the source file', 'translations/en.json', () => {}],
      [
        'a target reached through a symlinked directory',
        'linked/fr.json',
        () => link('translations', 'linked'),
      ],
      [
        'a target reached through .. after a missing directory',
        'translations/scratch/../fr.json',
        () => {},
      ],
      [
        'a hard link to the target',
        'hard.json',
        () => fs.linkSync('translations/fr.json', 'hard.json'),
      ],
    ])('%s', async (_name, metadataPath, setup) => {
      fs.writeFileSync('translations/fr.json', french);
      setup();

      await expectRejectedBeforeWriting(
        '--source-only',
        '--metadata',
        metadataPath
      );

      expect(fs.readFileSync('translations/fr.json', 'utf8')).toBe(french);
    });

    it('the target file when target files are merged', async () => {
      fs.writeFileSync('translations/fr.json', french);

      await expectRejectedBeforeWriting('--metadata', 'translations/fr.json');

      expect(fs.readFileSync('translations/fr.json', 'utf8')).toBe(french);
    });

    it.each([
      'translations/fr.json',
      'linked/fr.json',
      'missing/../linked/en.json',
      'missing/../linked/fr.json',
    ])('a path to an uncreated catalog through %s', async (metadataPath) => {
      fs.rmSync('translations/fr.json');
      link('translations', 'linked');

      await expectRejectedBeforeWriting(
        '--source-only',
        '--metadata',
        metadataPath
      );

      expect(fs.existsSync('translations/fr.json')).toBe(false);
    });

    it.each([
      'translations/en.json/metadata.json',
      'translations/fr.json/metadata.json',
      'translations',
    ])('refuses to use an output as a directory (%s)', async (metadataPath) => {
      fs.rmSync('translations/fr.json');
      await expectRejectedBeforeWriting(
        '--source-only',
        '--metadata',
        metadataPath
      );
      expect(fs.existsSync('translations/fr.json')).toBe(false);
    });

    it.each(['EN', 'FR'])(
      'checks the filesystem before allowing a missing catalog under another casing (%s)',
      async (locale) => {
        fs.rmSync('translations/fr.json');
        const metadataPath = `translations/${locale}.json`;
        if (fs.existsSync('TRANSLATIONS')) {
          await expectRejectedBeforeWriting(
            '--source-only',
            '--metadata',
            metadataPath
          );
        } else {
          await generate('--source-only', '--metadata', metadataPath);
          expect(read('translations/en.json')).toEqual(sourceCatalog);
          expect(Object.keys(read(metadataPath))).toEqual(
            Object.keys(sourceCatalog)
          );
        }
        expect(fs.existsSync('translations/fr.json')).toBe(false);
      }
    );

    it('rejects the extraction cache as a metadata destination', async () => {
      await expect(
        generate('--extraction-cache', '--metadata', 'gt-lock.json')
      ).rejects.toThrow('project lockfile');
      expect(aggregateInlineTranslations).not.toHaveBeenCalled();
      expect(fs.existsSync('gt-lock.json')).toBe(false);
    });

    it.skipIf(process.platform === 'win32')(
      'a dangling file symlink to a source file this run would create',
      async () => {
        fs.symlinkSync(path.resolve('translations/en.json'), 'meta.json');

        await expectRejectedBeforeWriting(
          '--source-only',
          '--metadata',
          'meta.json'
        );
      }
    );

    it('a source file in a directory this run would create', async () => {
      vi.mocked(generateSettings).mockResolvedValue({
        defaultLocale: 'en',
        locales: ['en', 'fr'],
        files: {
          resolvedPaths: {},
          placeholderPaths: { gt: 'translations/generated/[locale].json' },
        },
      } as unknown as Settings);
      link('translations', 'linked');

      await expectRejectedBeforeWriting(
        '--source-only',
        '--metadata',
        'linked/generated/en.json'
      );

      expect(fs.existsSync('translations/generated')).toBe(false);
    });

    // Windows collapses `current/..` before following the junction, so there the path is the catalog.
    it.skipIf(process.platform === 'win32')(
      'but accepts a path that only spells like one before symlinks resolve',
      async () => {
        fs.writeFileSync('translations/fr.json', french);
        fs.mkdirSync('elsewhere/batch', { recursive: true });
        link('translations', 'linked');
        link('elsewhere/batch', 'translations/current');

        await generate(
          '--source-only',
          '--metadata',
          'linked/current/../fr.json'
        );

        expect(fs.readFileSync('translations/fr.json', 'utf8')).toBe(french);
        expect(Object.keys(read('elsewhere/fr.json'))).toEqual(
          Object.keys(sourceCatalog)
        );
      }
    );
  });

  it.each([
    ['public/_gt', () => {}],
    ['Public/_gt', () => {}],
    [
      'shared/..gt',
      () => {
        fs.mkdirSync(path.join(projectRoot, 'shared/..gt'), {
          recursive: true,
        });
        fs.symlinkSync(
          path.join(projectRoot, 'shared'),
          path.join(projectRoot, 'public'),
          'junction'
        );
      },
    ],
    [
      'i18n',
      () => {
        fs.mkdirSync(path.join(projectRoot, 'public/_gt'), { recursive: true });
        fs.symlinkSync(
          path.join(projectRoot, 'public/_gt'),
          path.join(projectRoot, 'i18n'),
          'junction'
        );
      },
    ],
  ])(
    'refuses bare --metadata with source code snippets under public/ %s',
    async (output, setup) => {
      setup();
      vi.mocked(generateSettings).mockResolvedValue({
        defaultLocale: 'en',
        locales: ['en', 'fr'],
        files: {
          resolvedPaths: {},
          placeholderPaths: {
            gt: path.join(projectRoot, output, '[locale].json'),
          },
          gtJson: { parsingFlags: { includeSourceCodeContext: true } },
        },
      } as unknown as Settings);
      const originalCwd = process.cwd();
      process.chdir(projectRoot);

      try {
        await expect(generate('--source-only', '--metadata')).rejects.toThrow(
          'publicly served directory'
        );
      } finally {
        process.chdir(originalCwd);
      }
      expect(aggregateInlineTranslations).not.toHaveBeenCalled();
      expect(fs.existsSync(path.join(projectRoot, output, 'en.json'))).toBe(
        false
      );
      expect(
        fs.existsSync(path.join(projectRoot, output, 'en.metadata.json'))
      ).toBe(false);
    }
  );

  it.each([
    ['translations/[locale]', 'translations/en.metadata.json'],
    ['translations/[locale].JSON', 'translations/en.metadata.json'],
  ])(
    'writes the default metadata file for output %s to %s',
    async (output, expected) => {
      vi.mocked(generateSettings).mockResolvedValue({
        defaultLocale: 'en',
        locales: ['en', 'fr'],
        files: {
          resolvedPaths: {},
          placeholderPaths: { gt: path.join(projectRoot, output) },
        },
      } as unknown as Settings);

      await generate('--source-only', '--metadata');

      expect(Object.keys(read(expected))).toEqual(Object.keys(sourceCatalog));
    }
  );

  it.each([['--source-only'], ['--metadata', 'out/metadata.json']])(
    'fails %s when files.gt.output is not set',
    async (...args) => {
      vi.mocked(generateSettings).mockResolvedValue({
        defaultLocale: 'en',
        locales: ['en', 'fr'],
        files: { resolvedPaths: {}, placeholderPaths: {} },
      } as unknown as Settings);

      await expect(generate(...args)).rejects.toThrow('files.gt.output');
      expect(aggregateInlineTranslations).not.toHaveBeenCalled();
    }
  );
});
