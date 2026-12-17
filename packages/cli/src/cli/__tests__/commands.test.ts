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
  incompleteSourceOnlyScanError,
  metadataRequiresSourceOnlyError,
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

  it('rejects --metadata without --source-only before loading settings or scanning', async () => {
    vi.mocked(generateSettings).mockClear();
    vi.mocked(aggregateInlineTranslations).mockClear();

    await expect(generate('--metadata')).rejects.toThrow('exit 1');

    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      metadataRequiresSourceOnlyError
    );
    expect(generateSettings).not.toHaveBeenCalled();
    expect(aggregateInlineTranslations).not.toHaveBeenCalled();
  });

  it('writes only the source catalog with --source-only and never touches target locales', async () => {
    fs.rmSync(file('de'));
    setSource({ a: 'Save', b: 'Cancel' });

    await generate('--source-only');

    expect(read('en')).toEqual({ a: 'Save', b: 'Cancel' });
    expect(fs.existsSync(file('de'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'en.metadata.json'))).toBe(false);
    expect(saveExtractionCache).toHaveBeenCalledOnce();
  });

  it('writes adjacent <source>.metadata.json with --source-only --metadata and honors --check and --dry-run', async () => {
    const metadataPath = path.join(root, 'en.metadata.json');
    vi.mocked(aggregateInlineTranslations).mockResolvedValue({
      updates: [
        {
          dataFormat: 'JSX',
          source: 'Save',
          metadata: {
            hash: 'a',
            id: 'header.save',
            context: 'top bar',
            maxChars: 12,
            requiresReview: true,
            sourceCode: { 'src/header.tsx': [] },
            filePaths: ['src/header.tsx'],
          },
        },
        {
          dataFormat: 'JSX',
          source: 'Save',
          metadata: {
            hash: 'a',
            id: 'footer.save',
            context: 'top bar',
            maxChars: 12,
            filePaths: ['src/footer.tsx'],
          },
        },
        {
          dataFormat: 'MESSAGE_TREE',
          source: 'Cancel',
          metadata: {
            hash: 'b',
            filePaths: ['src/form.tsx'],
          },
        },
      ] as never,
      saveExtractionCache,
    });

    const expectedPaths = [file('en'), metadataPath].map((p) =>
      path.relative(process.cwd(), p)
    );

    await generate('--source-only', '--metadata', '--dry-run');
    expect(logger.step).toHaveBeenCalledExactlyOnceWith(
      `Dry run. Would write: ${expectedPaths.join(', ')}`
    );
    expect(read('en')).toEqual({ a: 'Save' });
    expect(fs.existsSync(metadataPath)).toBe(false);
    expect(read('de')).toEqual({ a: 'Speichern' });

    await expect(
      generate('--source-only', '--metadata', '--check')
    ).rejects.toThrow('exit 1');
    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      outdatedTranslationFilesError(expectedPaths)
    );

    vi.mocked(logger.step).mockClear();
    await generate('--source-only', '--metadata');

    expect(read('en')).toEqual({ a: 'Save', b: 'Cancel' });
    expect(read('de')).toEqual({ a: 'Speichern' });
    expect(JSON.parse(fs.readFileSync(metadataPath, 'utf8'))).toEqual({
      a: {
        dataFormat: 'JSX',
        context: 'top bar',
        maxChars: 12,
        filePaths: ['src/footer.tsx', 'src/header.tsx'],
        occurrences: [
          { id: 'footer.save', filePaths: ['src/footer.tsx'] },
          { id: 'header.save', filePaths: ['src/header.tsx'] },
        ],
      },
      b: {
        dataFormat: 'MESSAGE_TREE',
        filePaths: ['src/form.tsx'],
      },
    });
    expect(
      Object.keys(JSON.parse(fs.readFileSync(metadataPath, 'utf8')))
    ).toEqual(Object.keys(read('en')));

    vi.mocked(logger.step).mockClear();
    await generate('--source-only', '--metadata', '--check');
    expect(logger.step).toHaveBeenCalledExactlyOnceWith(upToDate);
  });

  it.each([[[]], [['--ignore-errors']]])(
    'fails before writing on incomplete scans in --source-only mode (%j)',
    async (extraFlags) => {
      setSource({ a: 'Save', b: 'Cancel' }, ['src/broken.tsx']);

      await expect(
        generate('--source-only', '--metadata', ...extraFlags)
      ).rejects.toThrow('exit 1');

      expect(logger.error).toHaveBeenCalledExactlyOnceWith(
        incompleteSourceOnlyScanError([path.join('src', 'broken.tsx')])
      );
      expect(read('en')).toEqual({ a: 'Save' });
      expect(fs.existsSync(path.join(root, 'en.metadata.json'))).toBe(false);
      expect(saveExtractionCache).not.toHaveBeenCalled();
    }
  );

  it('refuses --source-only when files.gt.output collides with a target locale or input file', async () => {
    vi.mocked(aggregateInlineTranslations).mockClear();
    useOutput('shared.json');

    await expect(generate('--source-only')).rejects.toThrow('exit 1');
    expect(fs.existsSync(path.join(root, 'shared.json'))).toBe(false);
    expect(aggregateInlineTranslations).not.toHaveBeenCalled();

    vi.mocked(generateSettings).mockResolvedValue({
      defaultLocale: 'en',
      locales: ['de'],
      config: file('en'),
      files: { placeholderPaths: { gt: path.join(root, '[locale].json') } },
    } as never);

    await expect(generate('--source-only')).rejects.toThrow('exit 1');
    expect(aggregateInlineTranslations).not.toHaveBeenCalled();
  });

  it('refuses --source-only when an existing source or metadata file holds invalid JSON', async () => {
    const broken = '[1, 2, 3]';
    fs.writeFileSync(file('en'), broken);

    await expect(generate('--source-only')).rejects.toThrow('exit 1');
    expect(fs.readFileSync(file('en'), 'utf8')).toBe(broken);

    fs.writeFileSync(file('en'), JSON.stringify({ a: 'Save' }));
    const metadataPath = path.join(root, 'en.metadata.json');
    fs.writeFileSync(metadataPath, '{ invalid');

    await expect(generate('--source-only', '--metadata')).rejects.toThrow(
      'exit 1'
    );
    expect(fs.readFileSync(metadataPath, 'utf8')).toBe('{ invalid');
  });
});
