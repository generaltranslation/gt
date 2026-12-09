import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  API_VERSION,
  ApiError,
  createAssetUploads,
  createBranch,
  createFileUploads,
  createProject,
  createProjectApiKey,
  ErrorCode,
  getProject,
  listBranches,
  listOrgs,
  listProjects,
  moveFiles,
  overwriteTranslations,
  publishFiles,
  putFileUpload,
  queryFiles,
  queryFilesContent,
  translateFiles,
  updateFiles,
  updateProject,
  uploadSourceFiles,
  uploadTranslations,
  upsertAssets,
} from '@generaltranslation/api';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { GeneralTranslation, type FileUpload } from '../index';

vi.mock('@noble/hashes/sha2.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@noble/hashes/sha2.js')>();
  return { ...actual, sha256: vi.fn(actual.sha256) };
});

vi.mock('@generaltranslation/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@generaltranslation/api')>()),
  createAssetUploads: vi.fn(),
  createBranch: vi.fn(),
  createFileUploads: vi.fn(),
  createProject: vi.fn(),
  createProjectApiKey: vi.fn(),
  getProject: vi.fn(),
  listBranches: vi.fn(),
  listOrgs: vi.fn(),
  listProjects: vi.fn(),
  moveFiles: vi.fn(),
  overwriteTranslations: vi.fn(),
  publishFiles: vi.fn(),
  putFileUpload: vi.fn(),
  queryFiles: vi.fn(),
  queryFilesContent: vi.fn(),
  translateFiles: vi.fn(),
  updateFiles: vi.fn(),
  updateProject: vi.fn(),
  uploadSourceFiles: vi.fn(),
  uploadTranslations: vi.fn(),
  upsertAssets: vi.fn(),
}));

function result<T>(data: T) {
  return {
    data,
    request: new Request('https://api.example.com'),
    response: new Response(),
  };
}

function failure(status: number, code?: string) {
  return {
    data: undefined,
    error: { error: `HTTP ${status}`, code },
    request: new Request('https://api.example.com'),
    response: new Response(null, { status }),
  };
}

function succeeded<T>(results: T[]) {
  return {
    summary: { total: results.length, succeeded: results.length, failed: 0 },
    results,
  };
}

function bodyOf(mock: unknown, call = 0) {
  return vi.mocked(mock as (options: { body: never }) => unknown).mock.calls[
    call
  ][0].body as Record<string, unknown[]>;
}

const customMapping = {
  source: { code: 'en-US' },
  target: { code: 'es-ES' },
};

const project = {
  id: 'project-id',
  name: 'Project',
  orgId: 'org-id',
  defaultLocale: 'en-US',
  currentLocales: ['es-ES'],
  autoApprove: false,
  cdnEnabled: true,
};

const branch = { id: 'branch-id', name: 'main', isDefault: true };

// The API client reads the global fetch when GeneralTranslation is constructed.
function account(fetch?: typeof globalThis.fetch) {
  if (fetch) vi.stubGlobal('fetch', fetch);
  return new GeneralTranslation({
    apiKey: 'key',
    baseUrl: 'https://api.example.com',
    localeConfig: { customMapping },
  });
}

function configuredProject(fetch?: typeof globalThis.fetch) {
  return account(fetch).project('project-id');
}

// queryJobs is called inside @generaltranslation/api, so it is served over fetch.
function jobsFetch(statusOf: (id: string) => Record<string, unknown>) {
  const requests: { pathname: string; jobs: { id: string }[] }[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const { jobs } = await request.json();
    requests.push({ pathname: new URL(request.url).pathname, jobs });
    return Response.json({
      results: jobs.map(({ id }: { id: string }) => ({ id, ...statusOf(id) })),
    });
  };
  return { fetch, requests };
}

describe.sequential('GeneralTranslation project and organization operations', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends canonical requests to each project scope without gt-project-id', async () => {
    const { createBranch: realCreateBranch } = await vi.importActual<
      typeof import('@generaltranslation/api')
    >('@generaltranslation/api');
    vi.mocked(createBranch).mockImplementation(realCreateBranch as never);
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Response.json(branch, { status: 201 })
    );
    vi.stubGlobal('fetch', fetchMock);
    await new GeneralTranslation({
      baseUrl: 'https://api.example.com',
      apiKey: 'old-key',
      localeConfig: { customMapping },
    })
      .project('old-project')
      .createBranch({ name: 'main' });

    await new GeneralTranslation({
      baseUrl: 'https://reconfigured.example.com',
      apiKey: 'new-key',
      projectId: 'new-project',
    }).createBranch({ name: 'main' });

    const [first, second] = fetchMock.mock.calls.map(
      ([input, init]) => new Request(input, init)
    );
    expect(new URL(first.url).pathname).toBe(
      '/v2/projects/old-project/branches'
    );
    expect(first.headers.get('gt-api-version')).toBe(API_VERSION);
    expect(first.headers.has('gt-project-id')).toBe(false);
    expect(new URL(second.url).origin).toBe('https://reconfigured.example.com');
    expect(new URL(second.url).pathname).toBe(
      '/v2/projects/new-project/branches'
    );
    expect(second.headers.get('authorization')).toBe('Bearer new-key');
    expect(second.headers.get('gt-api-version')).toBe(API_VERSION);
    expect(second.headers.has('gt-project-id')).toBe(false);
  });

  it('propagates a createBranch conflict without looking the branch up', async () => {
    vi.mocked(createBranch).mockResolvedValue(
      failure(409, 'already_exists') as never
    );

    await expect(
      configuredProject().createBranch({ name: 'feature', isDefault: true })
    ).rejects.toEqual(
      expect.objectContaining({
        name: 'ApiError',
        status: 409,
        code: 'already_exists',
      })
    );
    expect(listBranches).not.toHaveBeenCalled();
  });

  describe('syncDefaultLocale', () => {
    it('sends no update when the project already has the locale', async () => {
      vi.mocked(getProject).mockResolvedValue(result(project));

      await expect(
        configuredProject().syncDefaultLocale('source')
      ).resolves.toEqual({
        status: 'unchanged',
        previousDefaultLocale: 'source',
      });
      expect(updateProject).not.toHaveBeenCalled();
    });

    it('sends no update when the project has the locale under another spelling', async () => {
      vi.mocked(getProject).mockResolvedValue(result(project));

      await expect(
        configuredProject().syncDefaultLocale('en-us')
      ).resolves.toEqual({
        status: 'unchanged',
        previousDefaultLocale: 'source',
      });
      expect(updateProject).not.toHaveBeenCalled();
    });

    it('updates a stored code that is spelled like one of the app aliases', async () => {
      vi.mocked(getProject).mockResolvedValue(
        result({ ...project, defaultLocale: 'en' })
      );
      vi.mocked(updateProject).mockResolvedValue(result(project));
      const projectWithEnAlias = new GeneralTranslation({
        apiKey: 'api-key',
        localeConfig: { customMapping: { en: { code: 'en-US' } } },
      }).project('project-id');

      await expect(
        projectWithEnAlias.syncDefaultLocale('en-US')
      ).resolves.toMatchObject({ status: 'updated' });
      expect(bodyOf(updateProject)).toEqual({ defaultLocale: 'en-US' });
    });

    it('updates a different default locale in its service code', async () => {
      vi.mocked(getProject).mockResolvedValue(
        result({ ...project, defaultLocale: 'fr-FR' })
      );
      vi.mocked(updateProject).mockResolvedValue(result(project));

      await expect(
        configuredProject().syncDefaultLocale('source')
      ).resolves.toEqual({ status: 'updated', previousDefaultLocale: 'fr-FR' });
      expect(bodyOf(updateProject)).toEqual({ defaultLocale: 'en-US' });
    });

    it('returns a missing project:write permission instead of throwing it', async () => {
      vi.mocked(getProject).mockResolvedValue(
        result({ ...project, defaultLocale: 'fr-FR' })
      );
      vi.mocked(updateProject).mockResolvedValue(
        failure(403, 'permission_missing') as never
      );

      await expect(
        configuredProject().syncDefaultLocale('source')
      ).resolves.toEqual({
        status: 'permission_missing',
        previousDefaultLocale: 'fr-FR',
        error: expect.objectContaining({
          name: 'ApiError',
          code: 'permission_missing',
        }),
      });
    });

    it('throws any other update failure and a failed read', async () => {
      vi.mocked(getProject).mockResolvedValueOnce(
        result({ ...project, defaultLocale: 'fr-FR' })
      );
      vi.mocked(updateProject).mockResolvedValue(
        failure(403, 'forbidden') as never
      );
      const handle = configuredProject();

      await expect(handle.syncDefaultLocale('source')).rejects.toMatchObject({
        status: 403,
        code: 'forbidden',
      });
      vi.mocked(getProject).mockResolvedValueOnce(
        failure(403, 'permission_missing') as never
      );
      await expect(handle.syncDefaultLocale('source')).rejects.toMatchObject({
        code: 'permission_missing',
      });
      expect(updateProject).toHaveBeenCalledOnce();
    });
  });

  describe('createOrReuseBranch', () => {
    it('creates the branch without looking it up', async () => {
      vi.mocked(createBranch).mockResolvedValue(result(branch));

      await expect(
        configuredProject().createOrReuseBranch({
          name: 'main',
          isDefault: true,
        })
      ).resolves.toEqual(branch);
      expect(bodyOf(createBranch)).toEqual({ name: 'main', isDefault: true });
      expect(listBranches).not.toHaveBeenCalled();
    });

    it('returns the branch a concurrent run created', async () => {
      const existing = { ...branch, isDefault: false };
      vi.mocked(createBranch).mockResolvedValue(
        failure(409, 'already_exists') as never
      );
      vi.mocked(listBranches).mockResolvedValue(
        result({ items: [existing], nextCursor: null })
      );

      await expect(
        configuredProject().createOrReuseBranch({
          name: 'main',
          isDefault: true,
        })
      ).resolves.toEqual(existing);
      expect(vi.mocked(listBranches).mock.calls[0][0].query).toEqual({
        name: ['main'],
      });
    });

    it('throws the conflict when no branch has the name', async () => {
      vi.mocked(createBranch).mockResolvedValue(
        failure(409, 'already_exists') as never
      );
      vi.mocked(listBranches).mockResolvedValue(
        result({ items: [], nextCursor: null })
      );

      await expect(
        configuredProject().createOrReuseBranch({ name: 'main' })
      ).rejects.toMatchObject({ status: 409, code: 'already_exists' });
    });

    it('throws any other failure without a lookup', async () => {
      vi.mocked(createBranch).mockResolvedValue(
        failure(403, 'plan_feature_unavailable') as never
      );

      await expect(
        configuredProject().createOrReuseBranch({ name: 'feature' })
      ).rejects.toMatchObject({ code: 'plan_feature_unavailable' });
      expect(listBranches).not.toHaveBeenCalled();
    });
  });

  it('aliases the project locales from getProject', async () => {
    vi.mocked(getProject).mockResolvedValue(result(project));
    const adapter = configuredProject();

    await expect(adapter.get()).resolves.toEqual({
      ...project,
      defaultLocale: 'source',
      currentLocales: ['target'],
    });
  });

  it('restores a response locale to the identity configured with that exact code', async () => {
    vi.mocked(getProject).mockResolvedValue(
      result({ ...project, defaultLocale: 'en-US', currentLocales: ['en'] })
    );
    vi.stubGlobal('fetch', vi.fn());
    const handle = new GeneralTranslation({
      apiKey: 'key',
      projectId: 'project-id',
      localeConfig: {
        customMapping: { en: { code: 'en-US' }, generic: { code: 'en' } },
      },
    });

    await expect(handle.get()).resolves.toMatchObject({
      defaultLocale: 'en',
      currentLocales: ['generic'],
    });
  });

  it('restores configured identities without dialect fallback, the first alias winning a shared code', async () => {
    vi.mocked(getProject).mockResolvedValue(
      result({
        ...project,
        defaultLocale: 'en-US',
        currentLocales: ['en-US', 'en-GB', 'fr-FR', 'en-AU'],
      })
    );
    const handle = new GeneralTranslation({
      apiKey: 'key',
      projectId: 'project-id',
      localeConfig: {
        defaultLocale: 'en-us',
        locales: ['en-us', 'british', 'partner-uk'],
        customMapping: {
          british: { code: 'en-gb' },
          'partner-uk': { code: 'en-gb' },
        },
      },
    });

    await expect(handle.get()).resolves.toMatchObject({
      defaultLocale: 'en-us',
      currentLocales: ['en-us', 'british', 'fr-FR', 'en-AU'],
    });
  });

  it.each([
    ['source', 'target'],
    ['en-us', 'es-es'],
  ])(
    'canonicalizes upload locales %s / %s and stops sending sourceLocale for translations',
    async (sourceLocale, targetLocale) => {
      const uploadedFile = {
        branchId: 'branch-id',
        fileId: 'file-id',
        versionId: 'version-id',
        fileName: 'document.html',
        fileFormat: 'HTML' as const,
        status: 'succeeded' as const,
      };
      vi.mocked(uploadTranslations).mockResolvedValue(
        result(
          succeeded([
            { ...uploadedFile, locale: 'en-US' },
            { ...uploadedFile, locale: 'es-ES' },
          ])
        )
      );
      const adapter = configuredProject();

      const response = await adapter.uploadTranslations(
        [
          {
            source: {
              content: 'source',
              fileName: 'document.html',
              fileFormat: 'HTML',
            },
            translations: [
              {
                content: 'translation',
                fileName: 'document.html',
                fileFormat: 'HTML',
                locale: targetLocale,
              },
            ],
          },
        ],
        { sourceLocale }
      );

      expect(bodyOf(uploadTranslations)).toEqual({
        data: [
          expect.objectContaining({
            source: expect.not.objectContaining({ locale: expect.anything() }),
            translations: [expect.objectContaining({ locale: 'es-ES' })],
          }),
        ],
      });
      expect(response.results.map((file) => file.locale)).toEqual([
        'source',
        'target',
      ]);
    }
  );

  it('reports partial source upload failures without throwing', async () => {
    const saved = {
      branchId: 'branch-id',
      fileId: 'saved',
      versionId: 'version-id',
      fileName: 'saved.json',
      fileFormat: 'JSON' as const,
    };
    const failed = {
      ...saved,
      fileId: 'failed',
      fileName: 'failed.json',
      status: 'failed' as const,
      error: 'bad content',
    };
    vi.mocked(uploadSourceFiles).mockResolvedValue(
      result({
        summary: { total: 2, succeeded: 1, failed: 1 },
        results: [{ ...saved, status: 'succeeded' as const }, failed],
      })
    );
    const source = (fileName: string) => ({
      source: {
        content: '{}',
        fileName,
        fileFormat: 'JSON' as const,
        locale: 'source',
      },
    });

    const response = await configuredProject().uploadSourceFiles(
      [source('saved.json'), source('failed.json')],
      { sourceLocale: 'source' }
    );

    expect(response.summary).toEqual({ total: 2, succeeded: 1, failed: 1 });
    expect(response.results[1]).toEqual(failed);
    expect(bodyOf(uploadSourceFiles).sourceLocale).toBe('en-US');
  });

  it.each([
    ['the option', { sourceLocale: 'target' }, 'source', 'es-ES'],
    ['localeConfig.defaultLocale', {}, 'source', 'en-US'],
    ["neither, leaving the project's default", {}, undefined, undefined],
  ])(
    'takes the source upload locale from %s',
    async (_from, options, defaultLocale, sent) => {
      vi.mocked(uploadSourceFiles).mockResolvedValue(result(succeeded([])));
      const gt = new GeneralTranslation({
        apiKey: 'key',
        projectId: 'project-id',
        localeConfig: { defaultLocale, customMapping },
      });

      await gt.uploadSourceFiles(
        [
          {
            source: {
              content: '{}',
              fileName: 'file.json',
              fileFormat: 'JSON',
              locale: 'source',
            },
          },
        ],
        options
      );

      expect(bodyOf(uploadSourceFiles).sourceLocale).toBe(sent);
      expect('sourceLocale' in bodyOf(uploadSourceFiles)).toBe(
        sent !== undefined
      );
    }
  );

  it('reports partial translation upload and publish failures without throwing', async () => {
    const ids = {
      branchId: 'branch-id',
      fileId: 'file-id',
      versionId: 'version-id',
    };
    const translation = {
      ...ids,
      fileName: 'document.json',
      fileFormat: 'JSON' as const,
      locale: 'es-ES',
    };
    vi.mocked(uploadTranslations).mockResolvedValue(
      result({
        summary: { total: 2, succeeded: 1, failed: 1 },
        results: [
          { ...translation, status: 'succeeded' as const },
          {
            ...translation,
            locale: 'fr-FR',
            status: 'failed' as const,
            error: 'bad content',
          },
        ],
      })
    );
    vi.mocked(publishFiles).mockResolvedValue(
      result({
        summary: { total: 2, succeeded: 1, failed: 1 },
        results: [
          { ...ids, status: 'succeeded' as const, translations: [] },
          {
            ...ids,
            fileId: 'other-id',
            status: 'failed' as const,
            error: 'not found',
            translations: [],
          },
        ],
      })
    );
    const adapter = configuredProject();
    const file = (locale: string) => ({
      content: '{}',
      fileName: 'document.json',
      fileFormat: 'JSON' as const,
      locale,
    });

    const uploaded = await adapter.uploadTranslations([
      { source: file('source'), translations: [file('target'), file('fr')] },
    ]);
    const published = await adapter.publishFiles([
      { ...ids, publish: true },
      { ...ids, fileId: 'other-id', publish: true },
    ]);

    expect(uploaded.summary).toEqual({ total: 2, succeeded: 1, failed: 1 });
    expect(uploaded.results[1]).toEqual({
      ...translation,
      locale: 'fr-FR',
      status: 'failed',
      error: 'bad content',
    });
    expect(published.summary).toEqual({ total: 2, succeeded: 1, failed: 1 });
    expect(published.results[1]).toMatchObject({
      fileId: 'other-id',
      status: 'failed',
      error: 'not found',
    });
  });

  it('streams a signed download URL without API credentials', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(new Uint8Array([1, 2, 3])));
    const adapter = configuredProject(fetchMock);

    const stream = await adapter.fetchFileDownload(
      'https://bucket.example.com/file'
    );

    expect(new Uint8Array(await new Response(stream).arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3])
    );
    const request = new Request(...fetchMock.mock.calls[0]!);
    expect(request.url).toBe('https://bucket.example.com/file');
    expect(request.headers.has('authorization')).toBe(false);
  });

  it('awaits jobs through queryJobs with not_found as a terminal status', async () => {
    const statuses: Record<string, Record<string, unknown>> = {
      'failed-job': { status: 'failed', error: null },
      'missing-job': { status: 'not_found' },
      'done-job': { status: 'completed' },
    };
    const { fetch, requests } = jobsFetch((id) => statuses[id]);
    const adapter = configuredProject(fetch);
    const jobIds = ['failed-job', 'missing-job', 'done-job'];
    const jobs = jobIds.map((id) => ({ id, ...statuses[id] }));

    const onPoll = vi.fn();
    await expect(adapter.awaitJobs(jobIds, { onPoll })).resolves.toEqual({
      complete: true,
      jobs,
    });
    expect(onPoll).toHaveBeenCalledWith(jobs);
    expect(requests[0]).toEqual({
      pathname: '/v2/projects/project-id/jobs/query',
      jobs: jobIds.map((id) => ({ id })),
    });
  });

  it.each([
    ['its customMapping alias', { customMapping }, 'target'],
    ['its configured spelling', { locales: ['es-es'] }, 'es-es'],
  ])(
    'restores the locale of job subjects from every job read to %s',
    async (_identity, localeConfig, restored) => {
      const subject = {
        type: 'file_translation' as const,
        branchId: 'branch-id',
        fileId: 'file-id',
        versionId: 'version-id',
        locale: 'es-ES',
      };
      const job = {
        id: 'job-id',
        status: 'completed' as const,
        subject,
        error: null,
      };
      const aliased = { ...job, subject: { ...subject, locale: restored } };
      vi.mocked(translateFiles).mockResolvedValue(result({ jobs: [job] }));
      vi.stubGlobal('fetch', async (input: RequestInfo, init?: RequestInit) => {
        const request = new Request(input, init);
        return Response.json(
          request.method === 'GET' ? job : { results: [job] }
        );
      });
      const adapter = new GeneralTranslation({
        apiKey: 'key',
        projectId: 'project-id',
        localeConfig,
      });
      const onPoll = vi.fn();

      await expect(
        adapter.translateFiles([{ fileId: 'file-id', versionId: 'version-id' }])
      ).resolves.toEqual({ jobs: [aliased] });
      await expect(adapter.queryJobs(['job-id'])).resolves.toEqual({
        results: [aliased],
      });
      await expect(adapter.getJob('job-id')).resolves.toEqual(aliased);
      await expect(adapter.awaitJobs(['job-id'], { onPoll })).resolves.toEqual({
        complete: true,
        jobs: [aliased],
      });
      expect(onPoll).toHaveBeenCalledWith([aliased]);
    }
  );

  it('labels a translateFiles job with the requested target locale, not another alias of its code', async () => {
    const job = {
      id: 'job-id',
      status: 'queued' as const,
      subject: {
        type: 'file_translation' as const,
        branchId: 'branch-id',
        fileId: 'file-id',
        versionId: 'version-id',
        locale: 'es',
      },
      error: null,
    };
    vi.mocked(translateFiles).mockResolvedValue(result({ jobs: [job] }));
    const adapter = new GeneralTranslation({
      apiKey: 'key',
      projectId: 'project-id',
      localeConfig: { customMapping: { 'es-alt': { code: 'es' } } },
    });

    await expect(
      adapter.translateFiles([{ fileId: 'file-id', versionId: 'version-id' }], {
        targetLocales: ['es'],
      })
    ).resolves.toEqual({ jobs: [job] });
  });

  it('sends a translateFiles transform selector unchanged', async () => {
    vi.mocked(translateFiles).mockResolvedValue(result({ jobs: [] }));
    const adapter = configuredProject();

    await adapter.translateFiles([
      { fileId: 'file-id', versionId: 'version-id', transformFormat: 'HTML' },
    ]);

    expect(bodyOf(translateFiles).files).toEqual([
      { fileId: 'file-id', versionId: 'version-id', transformFormat: 'HTML' },
    ]);
  });

  it('rejects a publish list that repeats a file version before sending any request', async () => {
    const files = Array.from({ length: 101 }, (_, i) => ({
      fileId: `id-${i}`,
      versionId: 'v',
      branchId: 'b',
      publish: true,
    }));
    files[100] = { ...files[0], publish: false };
    const adapter = configuredProject();

    await expect(adapter.publishFiles(files)).rejects.toThrow(
      'Each branch, file, and version may appear once in a publish list'
    );
    expect(publishFiles).not.toHaveBeenCalled();
  });

  it('sends only contract fields for publish and overwrite', async () => {
    vi.mocked(publishFiles).mockResolvedValue(
      result(
        succeeded([
          {
            fileId: 'file-id',
            versionId: 'version-id',
            branchId: 'branch-id',
            status: 'succeeded' as const,
            translations: [{ locale: 'es-ES', status: 'succeeded' as const }],
          },
        ])
      )
    );
    vi.mocked(overwriteTranslations).mockResolvedValue(
      result(
        succeeded([
          {
            fileId: 'file-id',
            versionId: 'version-id',
            branchId: 'branch-id',
            locale: 'es-ES',
            status: 'succeeded' as const,
          },
        ])
      )
    );
    const adapter = configuredProject();

    const published = await adapter.publishFiles([
      {
        fileId: 'file-id',
        versionId: 'version-id',
        branchId: 'branch-id',
        publish: true,
        fileName: 'document.json',
      } as Parameters<typeof adapter.publishFiles>[0][number],
    ]);
    await adapter.overwriteTranslations([
      {
        fileName: 'document.json',
        locale: 'target',
        diff: '@@',
        branchId: 'branch-id',
        versionId: 'version-id',
        fileId: 'file-id',
        content: '{}',
      } as Parameters<typeof adapter.overwriteTranslations>[0][number],
    ]);

    expect(bodyOf(publishFiles)).toEqual({
      files: [
        {
          fileId: 'file-id',
          versionId: 'version-id',
          branchId: 'branch-id',
          publish: true,
        },
      ],
    });
    expect(published.results[0]).toMatchObject({
      status: 'succeeded',
      translations: [{ locale: 'target', status: 'succeeded' }],
    });
    expect(published.summary).toEqual({ total: 1, succeeded: 1, failed: 0 });
    expect(bodyOf(overwriteTranslations)).toEqual({
      translations: [
        {
          branchId: 'branch-id',
          versionId: 'version-id',
          fileId: 'file-id',
          content: btoa('{}'),
          locale: 'es-ES',
        },
      ],
    });
  });

  it('sends canonical read selectors that normalize alike once and answers every position in order', async () => {
    const metadata = {
      status: 'found' as const,
      fileId: 'file-id',
      locale: 'es-ES',
    };
    const content = {
      status: 'ready' as const,
      fileId: 'file-id',
      locale: 'es-ES',
      data: Buffer.from('{}').toString('base64'),
      fileFormat: 'JSON' as const,
    };
    const other = { status: 'not_found' as const, fileId: 'other-id' };
    vi.mocked(queryFiles).mockResolvedValue(
      result({ results: [metadata, other] })
    );
    vi.mocked(queryFilesContent).mockResolvedValue(
      result({ results: [content, other] })
    );
    const adapter = configuredProject();
    // The alias `target` and the canonical `es-es` both resolve to `es-ES`.
    const files = [
      { fileId: 'file-id', locale: 'target' },
      { fileId: 'other-id' },
      { fileId: 'file-id', locale: 'es-es' },
    ];

    const queried = await adapter.queryFiles(files);
    const downloaded = await adapter.queryFilesContent(files);

    const wire = [
      { fileId: 'file-id', locale: 'es-ES' },
      { fileId: 'other-id' },
    ];
    expect(bodyOf(queryFiles)).toEqual({ files: wire });
    expect(bodyOf(queryFilesContent)).toEqual({ files: wire });
    // Each position gets back the locale it requested.
    expect(queried.results).toEqual([
      { ...metadata, locale: 'target' },
      other,
      { ...metadata, locale: 'es-es' },
    ]);
    const ready = { ...content, data: '{}' };
    expect(downloaded.results).toEqual([
      { ...ready, locale: 'target' },
      other,
      { ...ready, locale: 'es-es' },
    ]);
  });

  it("uploads fonts to the scope's organization without a project lookup", async () => {
    vi.mocked(upsertAssets).mockResolvedValue(result(succeeded([])));
    const font = { assetType: 'FONT' as const, content: 'x', fileName: 'f' };

    await account().org('org-id').upsertAssets([font]);

    expect(getProject).not.toHaveBeenCalled();
    expect(
      vi.mocked(upsertAssets).mock.calls.map(([options]) => options.path)
    ).toEqual([{ orgId: 'org-id' }]);
  });

  it.each([
    ['moveFiles', 25],
    ['upsertAssets', 10],
  ] as const)(
    'batches %s at %i items and merges the summaries in request order',
    async (operation, cap) => {
      const ids = Array.from({ length: cap + 1 }, (_, i) => `item-${i}`);
      const items =
        operation === 'moveFiles'
          ? ids.map((id) => ({
              oldFileId: id,
              newFileId: `${id}-new`,
              newFileName: `${id}.json`,
            }))
          : ids.map((fileName) => ({ fileName, content: 'AA==' }));
      const echo = (key: string, itemKey: string) =>
        (async ({
          body,
        }: {
          body: Record<string, Array<Record<string, string>>>;
        }) =>
          result(
            succeeded(
              body[key].map((item) => ({
                [itemKey]: item[itemKey],
                status: 'succeeded',
              }))
            )
          )) as never;
      vi.mocked(moveFiles).mockImplementation(echo('moves', 'oldFileId'));
      vi.mocked(upsertAssets).mockImplementation(echo('assets', 'fileName'));
      const adapter = account();

      const response =
        operation === 'moveFiles'
          ? await adapter.project('project-id').moveFiles(items as never)
          : await adapter.org('org-id').upsertAssets(items as never);

      const mock = operation === 'moveFiles' ? moveFiles : upsertAssets;
      expect(
        vi
          .mocked(mock)
          .mock.calls.map(
            ([options]) =>
              (options.body as Record<string, unknown[]>)[
                operation === 'moveFiles' ? 'moves' : 'assets'
              ].length
          )
      ).toEqual([cap, 1]);
      expect(response.summary).toEqual({
        total: cap + 1,
        succeeded: cap + 1,
        failed: 0,
      });
      expect(response.results).toHaveLength(cap + 1);
      expect(
        response.results.map(
          (item) => Object.values(item as Record<string, string>)[0]
        )
      ).toEqual(ids);
    }
  );

  it.each([
    ['a chain across batches', ['A', 'B'], ['B', 'C']],
    ['a repeated old file ID', ['A', 'B'], ['A', 'C']],
    ['a repeated new file ID', ['A', 'B'], ['C', 'B']],
  ])(
    'rejects moves with %s before sending any request',
    async (_label, [firstOld, firstNew], [lastOld, lastNew]) => {
      const move = (oldFileId: string, newFileId: string) => ({
        oldFileId,
        newFileId,
        newFileName: `${newFileId}.json`,
      });
      // 26 moves: the first and last land in different 25-move batches.
      const moves = [
        move(firstOld, firstNew),
        ...Array.from({ length: 24 }, (_, i) => move(`old-${i}`, `new-${i}`)),
        move(lastOld, lastNew),
      ];

      await expect(configuredProject().moveFiles(moves)).rejects.toThrow(
        'Each old and each new file ID may appear once in a move list'
      );
      expect(moveFiles).not.toHaveBeenCalled();
    }
  );

  it('sends no request for an empty font list', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const adapter = account(fetchMock);

    await expect(adapter.org('org-id').upsertAssets([])).resolves.toEqual({
      summary: { total: 0, succeeded: 0, failed: 0 },
      results: [],
    });
    expect(upsertAssets).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('renames a branch or makes it the default on the canonical route', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Response.json({ id: 'branch-id', name: 'main', isDefault: true })
    );

    await expect(
      configuredProject(fetchMock).updateBranch('branch-id', {
        name: 'main',
        isDefault: true,
      })
    ).resolves.toEqual({ id: 'branch-id', name: 'main', isDefault: true });

    const request = new Request(...fetchMock.mock.calls[0]);
    expect(request.method).toBe('PATCH');
    expect(new URL(request.url).pathname).toBe(
      '/v2/projects/project-id/branches/branch-id'
    );
    expect(request.headers.get('gt-api-version')).toBe(API_VERSION);
    expect(request.headers.has('gt-project-id')).toBe(false);
    await expect(request.json()).resolves.toEqual({
      name: 'main',
      isDefault: true,
    });
  });

  describe('a batch that fails', () => {
    const moves = Array.from({ length: 26 }, (_, i) => ({
      oldFileId: `item-${i}`,
      newFileId: `item-${i}-new`,
      newFileName: `item-${i}.json`,
    }));
    const rejected = new ApiError(
      'Bad request',
      400,
      ErrorCode.INVALID_REQUEST
    );

    it('reports its items as failed when another batch succeeds', async () => {
      vi.mocked(moveFiles)
        .mockResolvedValueOnce(
          result(
            succeeded(
              moves.slice(0, 25).map(({ oldFileId, newFileId }) => ({
                oldFileId,
                newFileId,
                status: 'succeeded' as const,
              }))
            )
          )
        )
        .mockRejectedValueOnce(rejected);

      const response = await account().project('project-id').moveFiles(moves);

      expect(response.summary).toEqual({ total: 26, succeeded: 25, failed: 1 });
      expect(response.results[25]).toEqual({
        oldFileId: 'item-25',
        newFileId: 'item-25-new',
        status: 'failed',
        error: 'Bad request',
        code: 'invalid_request',
      });
    });

    it('passes on an error code newer than the generated types', async () => {
      vi.mocked(moveFiles)
        .mockResolvedValueOnce(result(succeeded([])))
        .mockRejectedValueOnce(
          new ApiError('Moves are paused', 409, 'moves_paused')
        );

      const response = await account().project('project-id').moveFiles(moves);

      expect(response.results.at(-1)).toMatchObject({
        status: 'failed',
        error: 'Moves are paused',
        code: 'moves_paused',
      });
    });

    it('reports each translation of its sources as failed, in order, keeping the saved batch', async () => {
      const file = (fileId: string, locale: string) => ({
        content: '{}',
        fileId,
        versionId: 'version-id',
        branchId: 'branch-id',
        fileName: `${fileId}.json`,
        fileFormat: 'JSON' as const,
        locale,
      });
      const files = Array.from({ length: 100 }, (_, i) => ({
        source: file(`file-${i}`, 'source'),
        translations: [file(`file-${i}`, 'target')],
      }));
      files.push({
        source: file('file-100', 'source'),
        translations: [file('file-100', 'target'), file('file-100', 'fr')],
      });
      const saved = files.slice(0, 100).map(({ source }) => ({
        branchId: 'branch-id',
        fileId: source.fileId,
        versionId: 'version-id',
        fileName: source.fileName,
        fileFormat: 'JSON' as const,
        status: 'succeeded' as const,
      }));
      vi.mocked(uploadTranslations).mockImplementation((async ({
        body,
      }: {
        body: { data: unknown[] };
      }) => {
        if (body.data.length < 100) throw rejected;
        return result(
          succeeded(saved.map((item) => ({ ...item, locale: 'es-ES' })))
        );
      }) as never);

      const response = await account()
        .project('project-id')
        .uploadTranslations(files);

      expect(response.summary).toEqual({
        total: 102,
        succeeded: 100,
        failed: 2,
      });
      expect(response.results.slice(0, 100)).toEqual(
        saved.map((item) => ({ ...item, locale: 'target' }))
      );
      expect(response.results.slice(100)).toEqual(
        ['target', 'fr'].map((locale) => ({
          branchId: 'branch-id',
          fileId: 'file-100',
          versionId: 'version-id',
          fileName: 'file-100.json',
          fileFormat: 'JSON',
          locale,
          status: 'failed',
          error: 'Bad request',
          code: 'invalid_request',
        }))
      );
    });

    it('is thrown when every batch fails', async () => {
      vi.mocked(moveFiles).mockRejectedValue(rejected);

      await expect(
        account().project('project-id').moveFiles(moves)
      ).rejects.toBe(rejected);
    });
  });

  it('batches every 100-item operation at the server cap', async () => {
    const ids = Array.from({ length: 101 }, (_, i) => `id-${i}`);
    const file = (fileId: string) => ({
      fileId,
      versionId: 'v',
      branchId: 'b',
    });
    const upload = (fileId: string) => ({
      source: {
        ...file(fileId),
        content: '{}',
        fileName: `${fileId}.json`,
        fileFormat: 'JSON' as const,
        locale: 'en-US',
      },
    });
    vi.mocked(publishFiles).mockResolvedValue(result(succeeded([])));
    // Reads answer one result per selector, in selector order.
    const notFound = ({ body }: { body: { files: { fileId: string }[] } }) =>
      Promise.resolve(
        result({
          results: body.files.map(({ fileId }) => ({
            status: 'not_found' as const,
            fileId,
          })),
        })
      ) as never;
    vi.mocked(queryFiles).mockImplementation(notFound);
    vi.mocked(queryFilesContent).mockImplementation(notFound);
    vi.mocked(translateFiles).mockResolvedValue(result({ jobs: [] }));
    vi.mocked(overwriteTranslations).mockResolvedValue(result(succeeded([])));
    vi.mocked(uploadSourceFiles).mockResolvedValue(result(succeeded([])));
    vi.mocked(uploadTranslations).mockResolvedValue(result(succeeded([])));
    const { fetch, requests } = jobsFetch(() => ({ status: 'completed' }));
    const adapter = configuredProject(fetch);

    await adapter.publishFiles(
      ids.map((id) => ({ ...file(id), publish: true }))
    );
    await adapter.queryFiles(ids.map(file));
    await adapter.queryFilesContent(ids.map(file));
    await adapter.translateFiles(ids.map(file));
    await adapter.overwriteTranslations(
      ids.map((id) => ({
        ...file(id),
        locale: 'es',
        content: '{}',
      }))
    );
    await adapter.uploadSourceFiles(ids.map(upload), { sourceLocale: 'en-US' });
    await adapter.uploadTranslations(
      ids.map((id) => ({ ...upload(id), translations: [] }))
    );
    const { results } = await adapter.queryJobs(ids);

    for (const [mock, key] of [
      [publishFiles, 'files'],
      [queryFiles, 'files'],
      [queryFilesContent, 'files'],
      [translateFiles, 'files'],
      [overwriteTranslations, 'translations'],
      [uploadSourceFiles, 'data'],
      [uploadTranslations, 'data'],
    ] as const) {
      expect(
        vi
          .mocked(mock)
          .mock.calls.map(
            ([options]) =>
              (options.body as Record<string, unknown[]>)[key].length
          ),
        key
      ).toEqual([100, 1]);
    }
    expect(requests.map(({ jobs }) => jobs.length)).toEqual([100, 1]);
    expect(results.map(({ id }) => id)).toEqual(ids);
  });

  it.each(['upsertAssets', 'overwriteTranslations'] as const)(
    'splits %s into requests within the body limit',
    async (operation) => {
      vi.mocked(upsertAssets).mockResolvedValue(result(succeeded([])));
      vi.mocked(overwriteTranslations).mockResolvedValue(result(succeeded([])));
      // Each is sent as 1.5MB of base64; the overwrite's text is 750,000 characters of 1,125,000 bytes.
      const large =
        operation === 'upsertAssets'
          ? 'x'.repeat(1_500_000)
          : 'é"'.repeat(375_000);

      if (operation === 'upsertAssets') {
        await account()
          .org('org-id')
          .upsertAssets(
            ['a', 'b', 'c'].map((fileName) => ({
              assetType: 'FONT' as const,
              content: large,
              fileName,
            }))
          );
      } else {
        await configuredProject().overwriteTranslations(
          ['a', 'b', 'c'].map((fileId) => ({
            fileId,
            versionId: 'v',
            branchId: 'b',
            locale: 'es',
            content: large,
          }))
        );
      }

      const bodies = vi
        .mocked(
          operation === 'upsertAssets' ? upsertAssets : overwriteTranslations
        )
        .mock.calls.map(([options]) => options.body);
      expect(
        bodies.map((body) => Object.values(body as object)[0].length)
      ).toEqual([2, 1]);
      for (const body of bodies) {
        expect(
          new TextEncoder().encode(JSON.stringify(body)).byteLength
        ).toBeLessThanOrEqual(4_000_000);
      }
    }
  );

  it('rejects an update list that repeats a target before sending any request', async () => {
    const files = Array.from({ length: 101 }, (_, i) => ({
      fileId: `id-${i}`,
      versionId: 'v',
      locale: 'target',
      metadata: { previewUrl: 'https://example.com/new' },
    }));
    // The canonical code names the same translation as its alias.
    files[100] = { ...files[0], locale: 'es-ES' };
    const adapter = configuredProject();

    await expect(adapter.updateFiles(files)).rejects.toThrow(
      'Each branch, file, version, and locale may appear once in an update list'
    );
    expect(updateFiles).not.toHaveBeenCalled();
  });

  it('updates files in the project, mapping translation locales in both directions', async () => {
    vi.mocked(updateFiles).mockResolvedValue(
      result({
        files: [
          {
            branchId: 'branch-id',
            fileId: 'page',
            versionId: 'v1',
            metadata: { previewUrl: 'https://example.com/page' },
          },
          {
            branchId: 'branch-id',
            fileId: 'page',
            versionId: 'v1',
            locale: 'es-ES',
            metadata: { previewUrl: 'https://example.com/es/page' },
          },
        ],
      }) as never
    );

    await expect(
      configuredProject().updateFiles([
        {
          fileId: 'page',
          versionId: 'v1',
          metadata: { previewUrl: 'https://example.com/page' },
        },
        {
          fileId: 'page',
          versionId: 'v1',
          locale: 'target',
          metadata: { previewUrl: 'https://example.com/es/page' },
        },
      ])
    ).resolves.toEqual({
      files: [
        {
          branchId: 'branch-id',
          fileId: 'page',
          versionId: 'v1',
          metadata: { previewUrl: 'https://example.com/page' },
        },
        {
          branchId: 'branch-id',
          fileId: 'page',
          versionId: 'v1',
          locale: 'target',
          metadata: { previewUrl: 'https://example.com/es/page' },
        },
      ],
    });
    expect(updateFiles).toHaveBeenCalledWith(
      expect.objectContaining({
        path: { projectId: 'project-id' },
        body: {
          files: [
            {
              fileId: 'page',
              versionId: 'v1',
              metadata: { previewUrl: 'https://example.com/page' },
            },
            {
              fileId: 'page',
              versionId: 'v1',
              locale: 'es-ES',
              metadata: { previewUrl: 'https://example.com/es/page' },
            },
          ],
        },
      })
    );
  });

  describe('files over the inline limit', () => {
    const large = '{"a":"' + 'x'.repeat(4_000_000) + '"}';
    const hashOf = (text: string) => bytesToHex(sha256(utf8ToBytes(text)));
    // Hashing 150MB takes longer than a test should, and no split depends on the hash.
    const skipHashing = () =>
      vi.mocked(sha256).mockImplementation(((bytes: Uint8Array) => {
        const hash = new Uint8Array(32);
        hash.set(bytes.subarray(0, 28));
        new DataView(hash.buffer).setUint32(28, bytes.length);
        return hash;
      }) as typeof sha256);
    const source = (content: string) => ({
      content,
      fileName: 'messages.json',
      fileFormat: 'JSON' as const,
      locale: 'en-US',
    });
    const presigned = {
      url: 'https://bucket.example.com/staged',
      headers: { 'x-amz-checksum-sha256': 'checksum' },
      expiresAt: '2026-11-05T00:00:00.000Z',
    };

    const presignEach = ({ body }: { body: { files: { sha256: string }[] } }) =>
      Promise.resolve(
        result({
          files: body.files.map(({ sha256: hash }) => ({
            sha256: hash,
            status: 'upload_required' as const,
            upload: presigned,
          })),
        })
      );

    beforeEach(() => {
      vi.mocked(uploadSourceFiles).mockResolvedValue(result(succeeded([])));
      vi.mocked(uploadTranslations).mockResolvedValue(result(succeeded([])));
      vi.mocked(createFileUploads).mockImplementation(presignEach as never);
    });

    it('PUTs a large source through createFileUploads and sends a reference to it', async () => {
      await configuredProject().uploadSourceFiles([{ source: source(large) }]);

      expect(bodyOf(createFileUploads)).toEqual({
        files: [
          {
            sha256: hashOf(large),
            fileFormat: 'JSON',
            size: large.length,
          },
        ],
      });
      expect(putFileUpload).toHaveBeenCalledOnce();
      const [upload, bytes] = vi.mocked(putFileUpload).mock.calls[0];
      expect(upload).toEqual(presigned);
      // Comparing the hash: deep-equal on 4MB of bytes takes seconds.
      expect(bytesToHex(sha256(bytes))).toBe(hashOf(large));
      expect(bodyOf(uploadSourceFiles).data).toEqual([
        {
          source: {
            fileName: 'messages.json',
            fileFormat: 'JSON',
            locale: 'en-US',
            upload: { sha256: hashOf(large) },
          },
        },
      ]);
    });

    describe('an image', () => {
      // No byte here is valid UTF-8, so a text round trip would change them.
      const imageOf = (size: number) => {
        const bytes = new Uint8Array(size).fill(0xff);
        bytes.set([0x52, 0x49, 0x46, 0x46, 0x00, 0x80]);
        return { bytes, base64: Buffer.from(bytes).toString('base64') };
      };
      const webp = (content: string) => ({
        content,
        fileName: 'hero.webp',
        fileFormat: 'WEBP' as const,
        locale: 'en-US',
      });

      it('is sent inline as the base64 it was given', async () => {
        const { base64 } = imageOf(1_000);

        await configuredProject().uploadSourceFiles([{ source: webp(base64) }]);

        expect(createFileUploads).not.toHaveBeenCalled();
        expect(bodyOf(uploadSourceFiles).data).toEqual([
          {
            source: {
              fileName: 'hero.webp',
              fileFormat: 'WEBP',
              locale: 'en-US',
              content: base64,
            },
          },
        ]);
      });

      it('is PUT as its bytes when no request holds it', async () => {
        const { bytes, base64 } = imageOf(4_000_000);
        const hash = bytesToHex(sha256(bytes));

        await configuredProject().uploadSourceFiles([{ source: webp(base64) }]);

        expect(bodyOf(createFileUploads)).toEqual({
          files: [{ sha256: hash, fileFormat: 'WEBP', size: bytes.length }],
        });
        const [, uploadedBytes] = vi.mocked(putFileUpload).mock.calls[0];
        expect(uploadedBytes.byteLength).toBe(bytes.length);
        expect(bytesToHex(sha256(uploadedBytes))).toBe(hash);
        expect(bodyOf(uploadSourceFiles).data[0]).toMatchObject({
          source: { upload: { sha256: hash } },
        });
      });

      it('is read back as the base64 the API returned', async () => {
        const { base64 } = imageOf(1_000);
        const selector = { branchId: 'branch-id', fileId: 'file-id' };
        vi.mocked(queryFilesContent).mockResolvedValue(
          result({
            results: [
              {
                ...selector,
                versionId: 'version-id',
                locale: 'es-ES',
                status: 'ready',
                fileFormat: 'WEBP',
                data: base64,
              },
            ],
          }) as never
        );

        const { results } = await configuredProject().queryFilesContent([
          { ...selector, locale: 'es-ES' },
        ]);

        expect(results[0].data).toBe(base64);
      });
    });

    it('sends formatMetadata inline as content while the file fits', async () => {
      const formatMetadata = { keyedMetadata: { a: { context: 'Greeting' } } };

      await configuredProject().uploadSourceFiles([
        { source: { ...source('{"a":"A"}'), formatMetadata } },
      ]);

      expect(createFileUploads).not.toHaveBeenCalled();
      expect(bodyOf(uploadSourceFiles).data[0].source).toMatchObject({
        formatMetadata: { content: formatMetadata },
      });
    });

    it("PUTs a large source's formatMetadata as JSON and sends a reference to it too", async () => {
      const formatMetadata = { keyedMetadata: { a: { context: 'Greeting' } } };
      const metadataJson = JSON.stringify(formatMetadata);

      await configuredProject().uploadSourceFiles([
        { source: { ...source(large), formatMetadata } },
      ]);

      expect(bodyOf(createFileUploads)).toEqual({
        files: [
          { sha256: hashOf(large), fileFormat: 'JSON', size: large.length },
          {
            sha256: hashOf(metadataJson),
            fileFormat: 'JSON',
            size: metadataJson.length,
          },
        ],
      });
      expect(putFileUpload).toHaveBeenCalledTimes(2);
      expect(bodyOf(uploadSourceFiles).data[0].source).toMatchObject({
        upload: { sha256: hashOf(large) },
        formatMetadata: { upload: { sha256: hashOf(metadataJson) } },
      });
    });

    it('uploads and sends only the request fields of a wider translation source and translation', async () => {
      const formatMetadata = { a: {} };
      const wideSource: FileUpload = {
        ...source(large),
        formatMetadata,
        checkedOutBranchId: 'checked-out',
      };
      const wideTranslation = {
        ...source('{"a":"B"}'),
        locale: 'fr',
        fileId: 'file-id',
        versionId: 'version-id',
        formatMetadata,
      };

      await configuredProject().uploadTranslations([
        { source: wideSource, translations: [wideTranslation] },
      ]);

      expect(bodyOf(createFileUploads)).toEqual({
        files: [
          { sha256: hashOf(large), fileFormat: 'JSON', size: large.length },
        ],
      });
      expect(putFileUpload).toHaveBeenCalledOnce();
      expect(bodyOf(uploadTranslations).data).toEqual([
        {
          source: {
            fileName: 'messages.json',
            fileFormat: 'JSON',
            upload: { sha256: hashOf(large) },
          },
          translations: [
            {
              fileName: 'messages.json',
              fileFormat: 'JSON',
              locale: 'fr',
              content: btoa('{"a":"B"}'),
            },
          ],
        },
      ]);
    });

    it('PUTs at most four files at a time, across batches and after a failed PUT', async () => {
      let inFlight = 0;
      let maxInFlight = 0;
      vi.mocked(putFileUpload).mockImplementation(async () => {
        maxInFlight = Math.max(maxInFlight, ++inFlight);
        // The first PUT fails while the rest of its group is still uploading.
        if (vi.mocked(putFileUpload).mock.calls.length === 1) {
          inFlight--;
          throw new Error('PUT failed');
        }
        await new Promise((resolve) => setTimeout(resolve, 1));
        inFlight--;
      });
      // Four large files on each side of the 100-source batch boundary.
      const files = Array.from({ length: 104 }, (_, index) => ({
        source: {
          ...source(index < 4 || index >= 100 ? large + index : '{}'),
          fileName: `${index}.json`,
        },
      }));

      const response = await configuredProject().uploadSourceFiles(files);

      expect(putFileUpload).toHaveBeenCalledTimes(8);
      expect(maxInFlight).toBe(4);
      expect(response.summary).toEqual({
        total: 100,
        succeeded: 0,
        failed: 100,
      });
      expect(uploadSourceFiles).toHaveBeenCalledOnce();
    });

    it('requests each group of upload URLs right before its PUTs', async () => {
      const events: string[] = [];
      vi.mocked(createFileUploads).mockImplementation((async ({
        body,
      }: {
        body: { files: { sha256: string }[] };
      }) => {
        events.push(`create ${body.files.length}`);
        return result({
          files: body.files.map(({ sha256: hash }) => ({
            sha256: hash,
            status: 'upload_required' as const,
            upload: presigned,
          })),
        });
      }) as never);
      vi.mocked(putFileUpload).mockImplementation(async () => {
        events.push('put');
      });
      const files = Array.from({ length: 6 }, (_, index) => ({
        source: { ...source(large + index), fileName: `${index}.json` },
      }));

      await configuredProject().uploadSourceFiles(files);

      expect(events).toEqual([
        'create 4',
        'put',
        'put',
        'put',
        'put',
        'create 2',
        'put',
        'put',
      ]);
    });

    it('skips the PUT for bytes the project already stores', async () => {
      vi.mocked(createFileUploads).mockResolvedValue(
        result({
          files: [{ sha256: hashOf(large), status: 'exists' as const }],
        })
      );

      await configuredProject().uploadSourceFiles([{ source: source(large) }]);

      expect(putFileUpload).not.toHaveBeenCalled();
      expect(bodyOf(uploadSourceFiles).data).toEqual([
        {
          source: expect.objectContaining({
            upload: { sha256: hashOf(large) },
          }),
        },
      ]);
    });

    it('keeps every other file of a translation upload inline, in place', async () => {
      await configuredProject().uploadTranslations([
        {
          source: source('{}'),
          translations: [
            { ...source('{"a":"b"}'), locale: 'es' },
            { ...source(large), locale: 'fr' },
          ],
        },
        {
          source: { ...source('{"second":1}'), fileName: 'second.json' },
          translations: [{ ...source('{"second":2}'), locale: 'es' }],
        },
      ]);

      const [{ source: sent, translations }, second] = bodyOf(
        uploadTranslations
      ).data as {
        source: Record<string, unknown>;
        translations: Record<string, unknown>[];
      }[];
      expect(second).toMatchObject({
        source: { content: btoa('{"second":1}') },
        translations: [{ content: btoa('{"second":2}') }],
      });
      expect(sent).toMatchObject({ content: btoa('{}') });
      expect(translations).toEqual([
        expect.objectContaining({ locale: 'es', content: btoa('{"a":"b"}') }),
        expect.objectContaining({
          locale: 'fr',
          upload: { sha256: hashOf(large) },
        }),
      ]);
      expect(translations[1]).not.toHaveProperty('content');
    });

    const bodyBytes = (mock: unknown) =>
      vi
        .mocked(mock as (options: { body: unknown }) => unknown)
        .mock.calls.map(
          ([{ body }]) =>
            new TextEncoder().encode(JSON.stringify(body)).byteLength
        );

    it('splits source files into requests that hold their content inline', async () => {
      const files = Array.from({ length: 30 }, (_, index) =>
        source(`${index}`.padEnd(300_000, 'x'))
      );

      await configuredProject().uploadSourceFiles(
        files.map((file) => ({ source: file }))
      );

      const sizes = bodyBytes(uploadSourceFiles);
      expect(sizes.length).toBeGreaterThan(1);
      expect(Math.max(...sizes)).toBeLessThanOrEqual(4_000_000);
      expect(createFileUploads).not.toHaveBeenCalled();
      expect(
        sizes.flatMap((_, call) =>
          (
            bodyOf(uploadSourceFiles, call).data as {
              source: { content: string };
            }[]
          ).map(({ source: file }) => file.content)
        )
      ).toEqual(files.map(({ content }) => btoa(content)));
    });

    it('keeps a request within the limit when base64 content has line breaks', async () => {
      const wrapped = btoa('x'.repeat(2_900_000)).replace(/.{76}/g, '$&\r\n');

      await configuredProject().uploadSourceFiles([
        {
          source: {
            ...source(wrapped),
            fileName: 'animation.lottie',
            fileFormat: 'LOTTIE' as const,
          },
        },
      ]);

      expect(Math.max(...bodyBytes(uploadSourceFiles))).toBeLessThanOrEqual(
        4_000_000
      );
    });

    it('splits source files into requests that name at most 150MB of uploads', async () => {
      skipHashing();
      const files = Array.from({ length: 40 }, (_, index) => ({
        source: { ...source(large), fileName: `${index}.json` },
      }));

      await configuredProject().uploadSourceFiles(files);

      const uploadedBytes = bodyBytes(uploadSourceFiles).map(
        (_, call) =>
          (bodyOf(uploadSourceFiles, call).data as { source: object }[]).filter(
            ({ source: file }) => 'upload' in file
          ).length * utf8ToBytes(large).byteLength
      );
      expect(uploadedBytes.reduce((sum, bytes) => sum + bytes)).toBe(
        40 * utf8ToBytes(large).byteLength
      );
      expect(Math.max(...uploadedBytes)).toBeLessThanOrEqual(150_000_000);
    });

    const translationsOf = (count: number) =>
      Array.from({ length: count }, (_, index) => ({
        ...source(large),
        fileName: `${index}.json`,
        locale: `es-${100 + index}`,
      }));

    it("sends one source's translations in one request while their bytes are within 150MB", async () => {
      skipHashing();
      await configuredProject().uploadTranslations([
        { source: source('{}'), translations: translationsOf(30) },
      ]);

      expect(bodyBytes(uploadTranslations)).toHaveLength(1);
    });

    it('refuses a file and locale named twice before sending either, as the API does within one request', async () => {
      const translations = translationsOf(40);
      // The project maps `target` to es-ES, so both name one service locale.
      translations[0].locale = 'es-ES';
      translations[39].locale = 'target';
      const identified = {
        ...source('{}'),
        fileId: 'file',
        branchId: 'branch',
      };
      const french = (content: string) => [
        { ...source(content), locale: 'fr' },
      ];

      await expect(
        configuredProject().uploadTranslations([
          { source: source('{}'), translations },
        ])
      ).rejects.toMatchObject({ status: 400, code: 'invalid_request' });
      await expect(
        configuredProject().uploadTranslations([
          { source: identified, translations: french('{"a":"un"}') },
          { source: identified, translations: french('{"a":"une"}') },
        ])
      ).rejects.toThrow('Duplicate source file and translation locale');
      // Without an ID the API takes both entries to be the file of that name.
      const named = (fileName: string, content: string) => ({
        source: { ...source('{}'), fileName },
        translations: french(content),
      });
      await expect(
        configuredProject().uploadTranslations([
          named('same.json', '{"a":"un"}'),
          ...Array.from({ length: 99 }, (_, index) =>
            named(`${index}.json`, '{}')
          ),
          named('same.json', '{"a":"une"}'),
        ])
      ).rejects.toMatchObject({ status: 400, code: 'invalid_request' });
      // The ID the API derives for a file sent without one names that same file.
      const byId = named('other.json', '{"a":"une"}');
      await expect(
        configuredProject().uploadTranslations([
          named('same.json', '{"a":"un"}'),
          { ...byId, source: { ...byId.source, fileId: hashOf('same.json') } },
        ])
      ).rejects.toMatchObject({ status: 400, code: 'invalid_request' });
      expect(createFileUploads).not.toHaveBeenCalled();
      expect(uploadTranslations).not.toHaveBeenCalled();
    });

    it('sizes base64 with line breaks by the bytes it uploads', async () => {
      skipHashing();
      const wrapped = btoa(large).replace(/.{76}/g, '$&\r\n');

      await configuredProject().uploadSourceFiles(
        Array.from({ length: 37 }, (_, index) => ({
          source: {
            ...source(wrapped),
            fileName: `${index}.lottie`,
            fileFormat: 'LOTTIE' as const,
          },
        }))
      );

      expect(bodyBytes(uploadSourceFiles)).toHaveLength(1);
    });

    it("splits one source's translations into requests that name at most 150MB of uploads", async () => {
      skipHashing();
      await configuredProject().uploadTranslations([
        {
          source: source('{}'),
          translations: translationsOf(40),
        },
      ]);

      const requests = bodyBytes(uploadTranslations).map(
        (_, call) =>
          bodyOf(uploadTranslations, call).data as {
            translations: { fileName: string }[];
          }[]
      );
      expect(requests.map((data) => data.length)).toEqual(
        requests.map(() => 1)
      );
      expect(
        requests.flatMap(([{ translations }]) =>
          translations.map(({ fileName }) => fileName)
        )
      ).toEqual(Array.from({ length: 40 }, (_, index) => `${index}.json`));
      const uploadedBytes = requests.map(
        ([{ translations }]) =>
          translations.filter((file) => 'upload' in file).length *
          utf8ToBytes(large).byteLength
      );
      expect(Math.max(...uploadedBytes)).toBeLessThanOrEqual(150_000_000);
      expect(Math.max(...bodyBytes(uploadTranslations))).toBeLessThanOrEqual(
        4_000_000
      );
    });

    it('splits translations in many locales into requests that hold their content inline', async () => {
      const named = (content: string, name: string) => ({
        ...source(content),
        fileName: `${name.padEnd(200, 'x')}.json`,
      });

      await configuredProject().uploadTranslations(
        Array.from({ length: 100 }, (_, file) => ({
          source: named('{"greeting":"Hello"}', `en/${file}`),
          translations: Array.from({ length: 125 }, (_, locale) => ({
            ...named('{"greeting":"Hola"}', `${locale}/${file}`),
            locale: `es-x-l${locale}`,
          })),
        }))
      );

      const sizes = bodyBytes(uploadTranslations);
      expect(Math.max(...sizes)).toBeLessThanOrEqual(4_000_000);
      expect(createFileUploads).not.toHaveBeenCalled();
      expect(
        sizes.flatMap((_, call) => bodyOf(uploadTranslations, call).data)
      ).toHaveLength(100);
    });

    it('overwrites a translation no request holds by reference', async () => {
      vi.mocked(overwriteTranslations).mockResolvedValue(result(succeeded([])));
      const target = { fileId: 'file', versionId: 'version', branchId: 'main' };

      await configuredProject().overwriteTranslations([
        { ...target, locale: 'es', content: 'hola' },
        { ...target, locale: 'fr', content: large },
      ]);

      expect(bodyOf(createFileUploads)).toEqual({
        files: [{ sha256: hashOf(large), size: large.length }],
      });
      const [upload, bytes] = vi.mocked(putFileUpload).mock.calls[0];
      expect(upload).toEqual(presigned);
      expect(bytesToHex(sha256(bytes))).toBe(hashOf(large));
      expect(bodyOf(overwriteTranslations).translations).toEqual([
        { ...target, locale: 'es', content: btoa('hola') },
        { ...target, locale: 'fr', upload: { sha256: hashOf(large) } },
      ]);
    });

    it('upserts each font no request holds by reference, in a request of its own, one at a time', async () => {
      const events: string[] = [];
      vi.mocked(upsertAssets).mockImplementation((async ({
        body,
      }: {
        body: { assets: { fileName: string }[] };
      }) => {
        events.push(`upsert ${body.assets.map(({ fileName }) => fileName)}`);
        return result(succeeded([]));
      }) as never);
      vi.mocked(createAssetUploads).mockImplementation(((
        options: Parameters<typeof presignEach>[0]
      ) => {
        events.push(`urls ${options.body.files.length}`);
        return presignEach(options);
      }) as never);
      vi.mocked(putFileUpload).mockImplementation(async () => {
        events.push('put');
      });
      const asset = { assetType: 'FONT' as const, family: 'Brand' };
      const small = (fileName: string) => ({
        ...asset,
        fileName,
        content: btoa(fileName),
      });

      await account()
        .org('org-id')
        .upsertAssets([
          small('a.ttf'),
          { ...asset, fileName: 'large.ttf', content: btoa(large) },
          { ...asset, fileName: 'larger.ttf', content: btoa(`${large}!`) },
          small('b.ttf'),
        ]);

      expect(events).toEqual([
        'upsert a.ttf',
        'urls 1',
        'put',
        'upsert large.ttf',
        'urls 1',
        'put',
        'upsert larger.ttf',
        'upsert b.ttf',
      ]);
      const [{ path, body }] = vi.mocked(createAssetUploads).mock.calls[0];
      expect(path).toEqual({ orgId: 'org-id' });
      expect(body).toEqual({
        files: [{ sha256: hashOf(large), size: large.length }],
      });
      const [upload, bytes] = vi.mocked(putFileUpload).mock.calls[0];
      expect(upload).toEqual(presigned);
      expect(bytesToHex(sha256(bytes))).toBe(hashOf(large));
      expect(bodyOf(upsertAssets, 1).assets).toEqual([
        {
          ...asset,
          fileName: 'large.ttf',
          upload: { sha256: hashOf(large) },
        },
      ]);
    });

    it('gives a font that line breaks push over the limit a request of its own', async () => {
      vi.mocked(upsertAssets).mockResolvedValue(result(succeeded([])));
      vi.mocked(createAssetUploads).mockImplementation(presignEach as never);
      const asset = { assetType: 'FONT' as const, family: 'Brand' };
      const wrapped = btoa('x'.repeat(2_900_000)).replace(/.{76}/g, '$&\r\n');

      await account()
        .org('org-id')
        .upsertAssets([
          { ...asset, fileName: 'wrapped.ttf', content: wrapped },
          { ...asset, fileName: 'small.ttf', content: btoa('small') },
        ]);

      expect(
        vi
          .mocked(upsertAssets)
          .mock.calls.map(([{ body }]) =>
            body.assets.map(({ fileName }) => fileName)
          )
      ).toEqual([['wrapped.ttf'], ['small.ttf']]);
    });

    it.each([
      'uploadSourceFiles',
      'uploadTranslations',
      'overwriteTranslations',
      'upsertAssets',
    ] as const)(
      "bounds the PUTs of %s by the call's timeout",
      async (operation) => {
        vi.mocked(overwriteTranslations).mockResolvedValue(
          result(succeeded([]))
        );
        vi.mocked(upsertAssets).mockResolvedValue(result(succeeded([])));
        vi.mocked(createAssetUploads).mockImplementation(presignEach as never);
        const options = { timeout: 20 };
        const project = configuredProject();

        if (operation === 'uploadSourceFiles') {
          await project.uploadSourceFiles([{ source: source(large) }], options);
        } else if (operation === 'uploadTranslations') {
          await project.uploadTranslations(
            [{ source: source(large), translations: [] }],
            options
          );
        } else if (operation === 'overwriteTranslations') {
          await project.overwriteTranslations(
            [{ fileId: 'f', versionId: 'v', locale: 'es', content: large }],
            options
          );
        } else {
          await account()
            .org('org-id')
            .upsertAssets(
              [{ assetType: 'FONT', fileName: 'f.ttf', content: btoa(large) }],
              options
            );
        }

        expect(vi.mocked(putFileUpload).mock.calls[0][2]).toEqual({
          timeoutMs: 20,
        });
      }
    );

    it('uploads the content a source and its translations cannot hold inline in one request', async () => {
      await configuredProject().uploadTranslations([
        {
          source: source('{}'),
          translations: Array.from({ length: 15 }, (_, index) => ({
            ...source(`${index}`.padEnd(300_000, 'x')),
            locale: `es-${100 + index}`,
          })),
        },
      ]);

      const [{ translations }] = bodyOf(uploadTranslations).data as {
        translations: { content?: string }[];
      }[];
      const inline = translations.filter((file) => 'content' in file);
      expect(inline.length).toBeGreaterThan(0);
      expect(inline.length).toBeLessThan(translations.length);
      expect(bodyBytes(uploadTranslations)).toEqual([expect.any(Number)]);
      expect(bodyBytes(uploadTranslations)[0]).toBeLessThanOrEqual(4_000_000);
      expect(putFileUpload).toHaveBeenCalledTimes(
        translations.length - inline.length
      );
    });
  });

  const createdProject = {
    id: 'project-id',
    name: 'Project',
    orgId: 'org-id',
    currentLocales: [],
    autoApprove: false,
    cdnEnabled: false,
  };

  it('creates a project under the organization with a canonical default locale', async () => {
    vi.mocked(createProject).mockResolvedValue(
      result({ ...createdProject, defaultLocale: 'en-US' })
    );
    const adapter = account();

    await expect(
      adapter.org('org-id').createProject({
        name: 'Project',
        defaultLocale: 'source',
      })
    ).resolves.toEqual({ ...createdProject, defaultLocale: 'source' });

    expect(createProject).toHaveBeenCalledWith(
      expect.objectContaining({
        path: { orgId: 'org-id' },
        body: { name: 'Project', defaultLocale: 'en-US' },
      })
    );
  });

  it.each(['first', 'second'])(
    'returns the requested alias %s when two aliases share a code',
    async (alias) => {
      vi.mocked(createProject).mockResolvedValue(
        result({ ...createdProject, defaultLocale: 'en-US' })
      );
      const org = new GeneralTranslation({
        apiKey: 'key',
        localeConfig: {
          customMapping: {
            first: { code: 'en-US' },
            second: { code: 'en-US' },
          },
        },
      }).org('org-id');

      await expect(
        org.createProject({ name: 'Project', defaultLocale: alias })
      ).resolves.toMatchObject({ defaultLocale: alias });
    }
  );

  it('lists projects across every cursor page', async () => {
    const listed = (id: string) => ({
      id,
      name: id,
      orgId: 'org-id',
      orgName: 'Org',
    });
    vi.mocked(listProjects)
      .mockResolvedValueOnce(
        result({ items: [listed('p1')], nextCursor: 'cursor-1' })
      )
      .mockResolvedValueOnce(
        result({ items: [listed('p2')], nextCursor: 'cursor-2' })
      )
      .mockResolvedValueOnce(
        result({ items: [listed('p3')], nextCursor: null })
      );
    const adapter = account();

    const projects = await adapter.listProjects();

    expect(projects.map((entry) => entry.id)).toEqual(['p1', 'p2', 'p3']);
    expect(
      vi.mocked(listProjects).mock.calls.map(([options]) => options.query)
    ).toEqual([
      { cursor: undefined },
      { cursor: 'cursor-1' },
      { cursor: 'cursor-2' },
    ]);
  });

  it('lists organizations across every cursor page', async () => {
    vi.mocked(listOrgs)
      .mockResolvedValueOnce(
        result({ items: [{ id: 'o1', name: 'Org 1' }], nextCursor: 'next' })
      )
      .mockResolvedValueOnce(
        result({ items: [{ id: 'o2', name: 'Org 2' }], nextCursor: null })
      );
    const adapter = account();

    const orgs = await adapter.listOrgs();

    expect(orgs.map((org) => org.id)).toEqual(['o1', 'o2']);
    expect(
      vi.mocked(listOrgs).mock.calls.map(([options]) => options.query)
    ).toEqual([{ cursor: undefined }, { cursor: 'next' }]);
  });

  it('creates a project API key with exactly the requested permissions', async () => {
    vi.mocked(createProjectApiKey).mockResolvedValue(
      result({
        id: 'key-id',
        name: 'Dev',
        key: 'gtx-secret',
        permissions: ['project:translations:generate' as const],
        createdAt: '2026-01-01T00:00:00.000Z',
        lastUsedAt: null,
      })
    );
    const adapter = account();

    const apiKey = await adapter.project('project-id').createApiKey({
      name: 'Dev',
      permissions: ['project:translations:generate'],
    });

    expect(apiKey.key).toBe('gtx-secret');
    expect(createProjectApiKey).toHaveBeenCalledWith(
      expect.objectContaining({
        path: { projectId: 'project-id' },
        body: { name: 'Dev', permissions: ['project:translations:generate'] },
      })
    );
  });
});
