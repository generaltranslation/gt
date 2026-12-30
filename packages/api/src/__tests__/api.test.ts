import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { API_VERSION } from '../transport/apiVersion';
import { awaitJobs } from '../operations/awaitJobs';
import {
  createBatches,
  DEFAULT_BATCH_SIZE,
  processBatches,
} from '../transport/batch';
import { createApiClient } from '../client/createApiClient';
import type { ApiClientConfig } from '../client/createApiClient';
import { ApiError, isTransientApiError } from '../transport/errors';
import { fetchFileDownload } from '../operations/fileDownloads';
import { putFileUpload } from '../operations/fileUploads';
import { paginate } from '../client/paginate';
import { createRetryingFetch } from '../transport/retry';
import { createDirectApiClient } from '../client/createDirectApiClient';
import {
  createProject,
  deleteProject,
  listBranches,
  listProjects,
  pluginInfo,
  queryJobs,
  translateContent,
} from '../generated';
import {
  createTimeoutFetch,
  DEFAULT_TIMEOUT_MS,
  resolveTransportOptions,
} from '../transport/transport';

afterEach(() => {
  vi.useRealTimers();
});

describe('resolveTransportOptions', () => {
  it('fills in each default and keeps what is set, including 0', () => {
    expect(resolveTransportOptions({})).toEqual({
      fetch: globalThis.fetch,
      retryPolicy: 'exponential',
      timeoutMs: DEFAULT_TIMEOUT_MS,
    });
    const fetchMock = vi.fn<typeof fetch>();
    expect(
      resolveTransportOptions({
        fetch: fetchMock,
        retryPolicy: 'none',
        timeoutMs: 0,
      })
    ).toEqual({ fetch: fetchMock, retryPolicy: 'none', timeoutMs: 0 });
  });
});

describe('createTimeoutFetch', () => {
  it('does not time out at once when the timeout is longer than a timer can hold', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn<typeof fetch>(
      async (_input, init) =>
        new Promise<Response>((resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason);
          });
          setTimeout(() => resolve(new Response('ok')), 50);
        })
    );
    const response = createTimeoutFetch({
      fetch: fetchMock,
      timeoutMs: Infinity,
    })('https://example.com/test');

    await vi.advanceTimersByTimeAsync(50);

    expect(await (await response).text()).toBe('ok');
  });

  it('aborts the signal handed to fetch after the configured timeout', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(
      async (_input, init) =>
        new Promise<Response>((_, reject) => {
          // Like fetch, reject with the signal's abort reason.
          init?.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason);
          });
        })
    );
    const response = createTimeoutFetch({ fetch: fetchMock, timeoutMs: 10 })(
      'https://example.com/test',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"value":"preserved"}',
      }
    );

    const expectation = expect(response).rejects.toThrow(
      'Request timed out after 10ms'
    );
    await vi.advanceTimersByTimeAsync(10);

    await expectation;
    const [request, init] = fetchMock.mock.calls[0];
    expect(init?.signal?.aborted).toBe(true);
    expect(request).toBeInstanceOf(Request);
    expect((request as Request).method).toBe('POST');
    expect((request as Request).headers.get('content-type')).toBe(
      'application/json'
    );
    await expect((request as Request).text()).resolves.toBe(
      '{"value":"preserved"}'
    );
  });

  it('aborts the request handed to fetch after the configured timeout', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(
      async (input) =>
        new Promise<Response>((_, reject) => {
          const { signal } = input as Request;
          signal.addEventListener('abort', () => reject(signal.reason));
        })
    );
    const response = createTimeoutFetch({ fetch: fetchMock, timeoutMs: 10 })(
      'https://example.com/test'
    );

    const expectation = expect(response).rejects.toMatchObject({
      name: 'TimeoutError',
      message: 'Request timed out after 10ms',
    });
    await vi.advanceTimersByTimeAsync(10);

    await expectation;
  });

  it("keeps a custom fetch's own cancellation error after the timeout", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(
      async () =>
        new Promise<Response>((_, reject) => {
          setTimeout(() => reject(new Error('custom fetch cancelled')), 20);
        })
    );
    const response = createTimeoutFetch({ fetch: fetchMock, timeoutMs: 10 })(
      'https://example.com/test'
    );

    const expectation = expect(response).rejects.toThrow(
      'custom fetch cancelled'
    );
    await vi.advanceTimersByTimeAsync(20);

    await expectation;
  });

  it('forwards caller aborts with their original reason', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(
      async (_input, init) =>
        new Promise<Response>((_, reject) => {
          const signal = init!.signal!;
          signal.addEventListener('abort', () => reject(signal.reason));
        })
    );
    const controller = new AbortController();
    const response = createTimeoutFetch(
      resolveTransportOptions({ fetch: fetchMock })
    )('https://example.com/test', { signal: controller.signal });

    controller.abort(new Error('caller gave up'));

    await expect(response).rejects.toThrow('caller gave up');
  });
});

describe('createRetryingFetch', () => {
  it('retries rate limits for non-idempotent methods', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response('rate limited', {
          status: 429,
          headers: { 'Retry-After': '0' },
        })
      )
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));

    const response = await createRetryingFetch(
      resolveTransportOptions({ fetch: fetchMock })
    )('https://example.com/test', { method: 'POST' });

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry non-idempotent methods after server errors', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('failed', { status: 500 }));

    const response = await createRetryingFetch(
      resolveTransportOptions({ fetch: fetchMock })
    )('https://example.com/test', { method: 'POST' });

    expect(response.status).toBe(500);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('does not retry non-idempotent methods after network errors', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError('fetch failed'));

    await expect(
      createRetryingFetch(resolveTransportOptions({ fetch: fetchMock }))(
        'https://example.com/test',
        {
          method: 'POST',
        }
      )
    ).rejects.toThrow('fetch failed');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each(['files/query', 'files/content/query'])(
    'retries the read-only POST %s like an idempotent request',
    async (path) => {
      vi.useFakeTimers();
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockRejectedValueOnce(new TypeError('fetch failed'))
        .mockResolvedValueOnce(
          Response.json(
            { error: 'failed', code: 'internal_error' },
            { status: 500 }
          )
        )
        .mockResolvedValueOnce(
          new Response('rate limited', {
            status: 429,
            headers: { 'Retry-After': '0' },
          })
        )
        .mockResolvedValueOnce(Response.json({ results: [] }));

      const pendingResponse = createRetryingFetch(
        resolveTransportOptions({ fetch: fetchMock })
      )(`https://example.com/v2/projects/project-id/${path}`, {
        method: 'POST',
        body: '{}',
      });
      await vi.advanceTimersByTimeAsync(3_500);

      expect((await pendingResponse).status).toBe(200);
      expect(fetchMock).toHaveBeenCalledTimes(4);
    }
  );

  it('returns the last response once the read-only POST retries run out', async () => {
    vi.useFakeTimers();
    const failure = () =>
      Response.json(
        { error: 'failed', code: 'internal_error' },
        { status: 500 }
      );
    const fetchMock = vi.fn<typeof fetch>(async () => failure());

    const pendingResponse = createRetryingFetch(
      resolveTransportOptions({ fetch: fetchMock })
    )('https://example.com/v2/projects/project-id/files/query', {
      method: 'POST',
      body: '{}',
    });
    await vi.advanceTimersByTimeAsync(3_500);

    const response = await pendingResponse;
    expect(response.status).toBe(500);
    expect(await response.text()).toBe(await failure().text());
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it.each([
    ['an uncoded 408', () => new Response('timeout', { status: 408 })],
    [
      'a 409 locked',
      () => Response.json({ error: 'busy', code: 'locked' }, { status: 409 }),
    ],
    [
      'a 404',
      () =>
        Response.json({ error: 'gone', code: 'not_found' }, { status: 404 }),
    ],
  ])('does not retry a read-only POST after %s', async (_name, failure) => {
    const fetchMock = vi.fn<typeof fetch>(async () => failure());

    const response = await createRetryingFetch(
      resolveTransportOptions({ fetch: fetchMock })
    )('https://example.com/v2/projects/project-id/files/content/query', {
      method: 'POST',
      body: '{}',
    });

    expect(response.status).toBe(failure().status);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('honors Retry-After HTTP dates and RateLimit-Reset fallbacks', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response('rate limited', {
          status: 429,
          headers: { 'Retry-After': new Date(Date.now() - 1000).toUTCString() },
        })
      )
      .mockResolvedValueOnce(
        new Response('rate limited', {
          status: 429,
          headers: { 'RateLimit-Reset': '0' },
        })
      )
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));

    const response = await createRetryingFetch(
      resolveTransportOptions({ fetch: fetchMock })
    )('https://example.com/test');

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('retries server errors with exponential backoff', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('failed', { status: 500 }))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));

    const pendingResponse = createRetryingFetch(
      resolveTransportOptions({ fetch: fetchMock })
    )('https://example.com/test');
    await vi.runAllTimersAsync();

    await expect(pendingResponse).resolves.toMatchObject({ status: 200 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('uses linear backoff when configured', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const attemptTimes: number[] = [];
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => {
      attemptTimes.push(Date.now());
      return attemptTimes.length === 4
        ? new Response('{}', { status: 200 })
        : new Response('failed', { status: 500 });
    });

    const pendingResponse = createRetryingFetch(
      resolveTransportOptions({
        fetch: fetchMock,
        retryPolicy: 'linear',
      })
    )('https://example.com/test');
    await vi.runAllTimersAsync();

    await expect(pendingResponse).resolves.toMatchObject({ status: 200 });
    expect(attemptTimes).toEqual([0, 500, 1_500, 3_000]);
  });

  it('returns the last server error after exhausting retries', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('failed', { status: 500 }));

    const pendingResponse = createRetryingFetch(
      resolveTransportOptions({ fetch: fetchMock })
    )('https://example.com/test');
    await vi.runAllTimersAsync();

    await expect(pendingResponse).resolves.toMatchObject({ status: 500 });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('propagates a network error on the final attempt', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError('fetch failed'));

    const pendingResponse = createRetryingFetch(
      resolveTransportOptions({ fetch: fetchMock })
    )('https://example.com/test');
    const expectation = expect(pendingResponse).rejects.toThrow('fetch failed');
    await vi.runAllTimersAsync();

    await expectation;
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('surfaces caller aborts instead of sleeping through them', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => {
      controller.abort(new Error('caller gave up'));
      throw controller.signal.reason;
    });

    // Real timers: without the abort check this would sleep 500ms+ retrying.
    await expect(
      createRetryingFetch(resolveTransportOptions({ fetch: fetchMock }))(
        'https://example.com/test',
        {
          signal: controller.signal,
        }
      )
    ).rejects.toThrow('caller gave up');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('returns a retryable response without sleeping when the caller aborts', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => {
      controller.abort();
      return new Response('rate limited', { status: 429 });
    });

    // Real timers: without the abort check this would sleep 60s on the 429.
    const response = await createRetryingFetch(
      resolveTransportOptions({ fetch: fetchMock })
    )('https://example.com/test', { signal: controller.signal });

    expect(response.status).toBe(429);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('stops sleeping when the caller aborts during the backoff', async () => {
    const controller = new AbortController();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('rate limited', { status: 429 }));

    // Real timers: without the abortable sleep this would wait the 60s 429 delay.
    const pending = createRetryingFetch(
      resolveTransportOptions({ fetch: fetchMock })
    )('https://example.com/test', { signal: controller.signal });
    setTimeout(() => controller.abort(new Error('caller gave up')), 10);

    // The caller gets the 429 it was waiting out, so it can honor the rate limit.
    const response = await pending;
    expect(response.status).toBe(429);
    await expect(response.text()).resolves.toBe('rate limited');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('does not retry when retryPolicy is none', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('failed', { status: 500 }));

    const response = await createRetryingFetch(
      resolveTransportOptions({
        fetch: fetchMock,
        retryPolicy: 'none',
      })
    )('https://example.com/test');

    expect(response.status).toBe(500);
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

describe('createApiClient', () => {
  it.each([
    ['an API key', { apiKey: 'api-key' }],
    [
      'a user token',
      {
        userTokenProvider: {
          getAccessToken: async () => 'token',
          refreshAccessToken: async () => undefined,
        },
      },
    ],
  ])(
    "forwards the caller's abort after a garbage collection with %s",
    async (_name, auth) => {
      // Node's Request copies follow their source's signal only while the source is reachable.
      setFlagsFromString('--expose-gc');
      const gc = runInNewContext('gc') as () => void;
      const client = createApiClient({
        ...auth,
        baseUrl: 'https://example.com',
        fetch: async (_input, init) =>
          new Promise((_, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(init.signal?.reason)
            );
          }),
        retryPolicy: 'none',
      });
      const controller = new AbortController();
      const reason = new Error('caller gave up');

      const request = client.get({ url: '/test', signal: controller.signal });
      await new Promise((resolve) => setTimeout(resolve, 10));
      gc();
      controller.abort(reason);

      await expect(
        Promise.race([
          request,
          new Promise((resolve) => setTimeout(resolve, 500, 'not aborted')),
        ])
      ).resolves.toMatchObject({ error: reason });
    }
  );

  it('configures the client URL and auth headers', async () => {
    let request: Request | undefined;
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async (input) => {
        request = new Request(input);
        return new Response('{}', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      });
    const client = createApiClient({
      apiKey: 'api-key',
      baseUrl: 'https://example.com',
      fetch: fetchMock,
    });

    await client.get({ url: '/test' });

    expect(request?.url).toBe('https://example.com/test');
    expect(request?.headers.get('Authorization')).toBe('Bearer api-key');
    expect(request?.headers.has('gt-project-id')).toBe(false);
    expect(request?.headers.get('gt-api-version')).toBe(API_VERSION);
  });

  it('sends the per-call gt-api-version on generated calls, never gt-project-id', async () => {
    const requests: Request[] = [];
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async (input) => {
        requests.push(new Request(input));
        return Response.json({ results: [] });
      });
    const client = createApiClient({
      baseUrl: 'https://example.com',
      fetch: fetchMock,
    });

    await queryJobs({
      body: { jobs: [{ id: 'one' }] },
      client,
      headers: { 'gt-api-version': API_VERSION },
      path: { projectId: 'project-id' },
    });
    await pluginInfo({
      body: { fileName: 'design.fig' },
      client,
      headers: { 'gt-api-version': API_VERSION },
      path: { provider: 'figma' },
    });

    expect(
      requests.map((request) => [
        new URL(request.url).pathname,
        request.headers.get('gt-api-version'),
        request.headers.has('gt-project-id'),
      ])
    ).toEqual([
      ['/v2/projects/project-id/jobs/query', API_VERSION, false],
      ['/v1/integrations/plugins/figma/info', API_VERSION, false],
    ]);
  });

  it('uses a user token when no explicit API key is configured', async () => {
    let request: Request | undefined;
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async (input) => {
        request = new Request(input);
        return new Response('{}', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      });
    const client = createApiClient({
      baseUrl: 'https://example.com',
      fetch: fetchMock,
      userTokenProvider: {
        getAccessToken: async () => 'user-access-token',
        refreshAccessToken: vi.fn(),
      },
    });

    await client.get({ url: '/test' });

    expect(request?.headers.get('Authorization')).toBe(
      'Bearer user-access-token'
    );
  });

  it('keeps explicit API keys ahead of user tokens', async () => {
    let request: Request | undefined;
    const getAccessToken = vi.fn().mockReturnValue('user-access-token');
    const client = createApiClient({
      apiKey: 'api-key',
      baseUrl: 'https://example.com',
      fetch: vi.fn<typeof fetch>().mockImplementation(async (input) => {
        request = new Request(input);
        return new Response('{}', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
      userTokenProvider: {
        getAccessToken,
        refreshAccessToken: vi.fn(),
      },
    });

    await client.get({ url: '/test' });

    expect(request?.headers.get('Authorization')).toBe('Bearer api-key');
    expect(getAccessToken).not.toHaveBeenCalled();
  });

  it('leaves a per-request Authorization header alone, even on a 401', async () => {
    const authorizationHeaders: Array<string | null> = [];
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async (input) => {
        authorizationHeaders.push(
          new Request(input).headers.get('Authorization')
        );
        return new Response('unauthorized', { status: 401 });
      });
    const getAccessToken = vi.fn().mockReturnValue('user-access-token');
    const refreshAccessToken = vi.fn().mockResolvedValue('refreshed-token');
    const client = createApiClient({
      baseUrl: 'https://example.com',
      fetch: fetchMock,
      retryPolicy: 'none',
      userTokenProvider: { getAccessToken, refreshAccessToken },
    });

    const result = await client.get({
      url: '/test',
      headers: { Authorization: 'Bearer per-request-key' },
    });

    expect(result.response.status).toBe(401);
    expect(authorizationHeaders).toEqual(['Bearer per-request-key']);
    expect(getAccessToken).not.toHaveBeenCalled();
    expect(refreshAccessToken).not.toHaveBeenCalled();
  });

  it('refreshes a user token and retries once after a 401', async () => {
    const authorizationHeaders: Array<string | null> = [];
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async (input) => {
        authorizationHeaders.push(
          new Request(input).headers.get('Authorization')
        );
        return authorizationHeaders.length === 1
          ? new Response('unauthorized', { status: 401 })
          : new Response('{}', {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
      });
    const refreshAccessToken = vi.fn().mockResolvedValue('refreshed-token');
    const client = createApiClient({
      baseUrl: 'https://example.com',
      fetch: fetchMock,
      retryPolicy: 'none',
      userTokenProvider: {
        getAccessToken: async () => 'expired-token',
        refreshAccessToken,
      },
    });

    const result = await client.get({ url: '/test' });

    expect(result.response.status).toBe(200);
    expect(authorizationHeaders).toEqual([
      'Bearer expired-token',
      'Bearer refreshed-token',
    ]);
    expect(refreshAccessToken).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('refreshes the token for a file query without reading the 401 body', async () => {
    const pull = vi.fn();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        // A body that never finishes: reading it would hold the refresh up.
        new Response(new ReadableStream({ pull }, { highWaterMark: 0 }), {
          status: 401,
        })
      )
      .mockResolvedValueOnce(
        new Response('{}', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );
    const refreshAccessToken = vi.fn().mockResolvedValue('refreshed-token');
    const client = createApiClient({
      baseUrl: 'https://example.com',
      fetch: fetchMock,
      userTokenProvider: {
        getAccessToken: async () => 'expired-token',
        refreshAccessToken,
      },
    });

    const result = await client.post({
      url: '/v2/projects/project-1/files/content/query',
      body: {},
      headers: { 'Content-Type': 'application/json' },
    });

    expect(result.response.status).toBe(200);
    expect(refreshAccessToken).toHaveBeenCalledOnce();
    expect(pull).not.toHaveBeenCalled();
  });

  it('preserves POST method/body and stops after a second 401', async () => {
    const attempts: {
      method: string;
      body: string;
      authorization: string | null;
    }[] = [];
    const refreshAccessToken = vi.fn().mockResolvedValue('refreshed-token');
    const client = createApiClient({
      baseUrl: 'https://example.com',
      retryPolicy: 'none',
      fetch: async (input) => {
        const request = new Request(input);
        attempts.push({
          method: request.method,
          body: await request.text(),
          authorization: request.headers.get('Authorization'),
        });
        return new Response('unauthorized', { status: 401 });
      },
      userTokenProvider: {
        getAccessToken: async () => 'expired-token',
        refreshAccessToken,
      },
    });
    const result = await client.post({
      url: '/test',
      body: { value: 'preserved' },
      headers: { 'Content-Type': 'application/json' },
    });
    expect(result.response.status).toBe(401);
    expect(attempts).toEqual([
      {
        method: 'POST',
        body: '{"value":"preserved"}',
        authorization: 'Bearer expired-token',
      },
      {
        method: 'POST',
        body: '{"value":"preserved"}',
        authorization: 'Bearer refreshed-token',
      },
    ]);
    expect(refreshAccessToken).toHaveBeenCalledOnce();
  });

  it('times out requests after the configured timeoutMs', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(
      async (_input, init) =>
        new Promise<Response>((_, reject) => {
          // Like fetch, reject with the signal's abort reason.
          init?.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason);
          });
        })
    );
    const client = createApiClient({
      baseUrl: 'https://example.com',
      fetch: fetchMock,
      retryPolicy: 'none',
      timeoutMs: 10,
    });

    const pendingResponse = client.get({ url: '/test', throwOnError: true });
    const expectation = expect(pendingResponse).rejects.toThrow(
      'Request timed out after 10ms'
    );
    await vi.advanceTimersByTimeAsync(10);

    await expectation;
  });
});

describe('createApiClient errors', () => {
  const client = createApiClient({
    baseUrl: 'https://example.com',
    fetch: async () =>
      Response.json(
        { error: 'Forbidden project', code: 'permission_missing' },
        { status: 403 }
      ),
    retryPolicy: 'none',
  });

  it('throws an ApiError with the status and code for throwOnError calls', async () => {
    const error = await client
      .get({ url: '/test', throwOnError: true })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 403,
      code: 'permission_missing',
      message: 'Forbidden project',
    });
  });

  it('keeps the project ID when indexing fails after creation', async () => {
    const error = {
      code: 'project_created_indexing_failed',
      error: 'Indexing failed',
      projectId: 'prj_created',
    };
    const client = createApiClient({
      baseUrl: 'https://example.com',
      fetch: async () => Response.json(error, { status: 500 }),
    });
    await expect(
      createProject({
        client,
        path: { orgId: 'org_test' },
        body: {
          name: 'Example',
          defaultLocale: 'en',
          contextGroupIds: ['cg_test'],
        },
        throwOnError: true,
      })
    ).rejects.toMatchObject({
      status: 500,
      code: error.code,
      projectId: 'prj_created',
    });
  });

  it('preserves a committed deletion instead of retrying into not_found', async () => {
    const failure = {
      code: 'deletion_cleanup_failed',
      error: 'Cleanup failed',
    };
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json(failure, { status: 500 }))
      .mockResolvedValueOnce(
        Response.json({ code: 'not_found' }, { status: 404 })
      );
    const client = createApiClient({ baseUrl: 'https://example.com', fetch });
    const response = await client.send({
      method: 'DELETE',
      url: '/v2/projects/prj_test',
    });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(failure);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each(['buffered', 'unclonable'])(
    'recognizes committed deletion with %s fetch responses',
    async (kind) => {
      const error = {
        code: 'deletion_cleanup_failed',
        error: 'Cleanup failed',
      };
      const response = Response.json(error, { status: 500 });
      if (kind === 'buffered') {
        const copy = response.clone();
        Object.defineProperty(copy, 'body', { value: undefined });
        vi.spyOn(response, 'clone').mockReturnValue(copy);
      } else {
        vi.spyOn(response, 'clone').mockImplementation(() => {
          throw new TypeError('Cannot tee response');
        });
      }
      const fetch = vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(response)
        .mockResolvedValueOnce(
          Response.json({ code: 'not_found' }, { status: 404 })
        );
      const client = createApiClient({ baseUrl: 'https://example.com', fetch });
      await expect(
        deleteProject({
          client,
          path: { projectId: 'prj_test' },
          throwOnError: true,
        })
      ).rejects.toMatchObject({ status: 500, code: error.code });
      expect(fetch).toHaveBeenCalledOnce();
    }
  );

  it.each(['caller', 'timeout'])(
    'stops a stalled DELETE body on %s cancellation without replaying it',
    async (cause) => {
      vi.useFakeTimers();
      const abort = new AbortController();
      const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
        const { signal } = new Request(input, init);
        const response = new Response(
          new ReadableStream({
            start(controller) {
              signal.addEventListener('abort', () => {
                // Node 20 and 22 cancel the original body on abort, marking it used.
                if (!response.bodyUsed)
                  void response.body?.cancel(signal.reason);
                controller.error(signal.reason);
              });
            },
          }),
          { status: 500 }
        );
        return response;
      });
      const client = createApiClient({
        baseUrl: 'https://example.com',
        fetch,
        timeoutMs: 50,
      });
      const pending = deleteProject({
        client,
        path: { projectId: 'prj_test' },
        signal: abort.signal,
      });
      await vi.advanceTimersByTimeAsync(1);
      if (cause === 'caller') abort.abort(new Error('caller cancelled'));
      await vi.advanceTimersByTimeAsync(cause === 'caller' ? 1 : 50);
      const outcome = await Promise.race([pending, Promise.resolve(null)]);
      expect(outcome?.response?.status).toBe(500);
      expect(outcome?.error).toMatchObject({
        message:
          cause === 'caller'
            ? 'caller cancelled'
            : 'Request timed out after 50ms',
      });
      expect(fetch).toHaveBeenCalledOnce();
    }
  );

  it('can discard a truncated DELETE error without an unhandled rejection', async () => {
    vi.useFakeTimers();
    const broken = new ReadableStream({
      start(controller) {
        controller.error(new TypeError('terminated'));
      },
    });
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response(broken, { status: 500 }))
      .mockResolvedValueOnce(Response.json({ deleted: true }));
    const pending = deleteProject({
      client: createApiClient({ baseUrl: 'https://example.com', fetch }),
      path: { projectId: 'prj_test' },
    });
    await vi.advanceTimersByTimeAsync(500);
    expect((await pending).data).toEqual({ deleted: true });
  });

  it('keeps the retry window for a delayed DELETE error when timeoutMs is Infinity', async () => {
    vi.useFakeTimers();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        setTimeout(() => {
          controller.enqueue(
            new TextEncoder().encode('{"code":"internal_error"}')
          );
          controller.close();
        }, 30);
      },
    });
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response(body, { status: 500 }))
      .mockResolvedValueOnce(Response.json({ deleted: true }));
    const pending = deleteProject({
      client: createApiClient({
        baseUrl: 'https://example.com',
        fetch,
        timeoutMs: Infinity,
      }),
      path: { projectId: 'prj_test' },
    });
    await vi.advanceTimersByTimeAsync(530);
    expect((await pending).data).toEqual({ deleted: true });
  });

  it('still retries a transient DELETE response', async () => {
    vi.useFakeTimers();
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(
        Response.json({ code: 'internal_error' }, { status: 500 })
      )
      .mockResolvedValueOnce(Response.json({ deleted: true }));
    const pending = deleteProject({
      client: createApiClient({ baseUrl: 'https://example.com', fetch }),
      path: { projectId: 'prj_test' },
    });
    await vi.advanceTimersByTimeAsync(500);
    expect((await pending).data).toEqual({ deleted: true });
  });

  it('keeps a code this SDK does not know yet', async () => {
    const futureClient = createApiClient({
      baseUrl: 'https://example.com',
      fetch: async () =>
        Response.json(
          { error: 'Something new', code: 'brand_new_code' },
          { status: 409 }
        ),
      retryPolicy: 'none',
    });

    await expect(
      futureClient.get({ url: '/test', throwOnError: true })
    ).rejects.toMatchObject({ status: 409, code: 'brand_new_code' });
  });

  it('leaves the code undefined for a plain-text error body', async () => {
    const textClient = createApiClient({
      baseUrl: 'https://example.com',
      fetch: async () => new Response('Unauthorized!', { status: 401 }),
      retryPolicy: 'none',
    });

    const error = await textClient
      .get({ url: '/test', throwOnError: true })
      .catch((caught: unknown) => caught);
    expect(error).toMatchObject({ status: 401, message: 'Unauthorized!' });
    expect((error as ApiError).code).toBeUndefined();
  });

  const htmlErrorPage = {
    body: '<html><body>Bad Gateway</body></html>',
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  };
  it.each([
    {
      name: 'the status text for an empty error body',
      body: null,
      init: { status: 503, statusText: 'Service Unavailable' },
      expected: { status: 503, message: 'Service Unavailable' },
    },
    {
      name: 'the status text for an HTML error page',
      body: htmlErrorPage.body,
      init: {
        status: 502,
        statusText: 'Bad Gateway',
        headers: htmlErrorPage.headers,
      },
      expected: { status: 502, message: 'Bad Gateway' },
    },
    {
      name: 'the status code for an HTML error page without status text',
      body: htmlErrorPage.body,
      init: { status: 502, headers: htmlErrorPage.headers },
      expected: { status: 502, message: 'HTTP 502' },
    },
    {
      name: 'the status code for an empty error body without status text',
      body: null,
      init: { status: 503 },
      expected: { status: 503, message: 'HTTP 503' },
    },
  ])('falls back to $name', async ({ body, init, expected }) => {
    const failingClient = createApiClient({
      baseUrl: 'https://example.com',
      fetch: async () => new Response(body, init),
      retryPolicy: 'none',
    });

    await expect(
      failingClient.get({ url: '/test', throwOnError: true })
    ).rejects.toMatchObject(expected);
  });

  it('keeps the decoded body in non-throwing results', async () => {
    const result = await client.get({ url: '/test' });

    expect(result.error).toEqual({
      error: 'Forbidden project',
      code: 'permission_missing',
    });
  });
});

describe('createApiClient compression', () => {
  const largeBody = { text: 'x'.repeat(32 * 1024) };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function gunzip(bytes: ArrayBuffer): Promise<string> {
    return new Response(
      new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
    ).text();
  }

  /** Records each request's encoding and raw body, answering with `responses` in turn. */
  function recordingClient(
    responses: Response[] = [],
    config: Partial<ApiClientConfig> = {}
  ) {
    const requests: { encoding: string | null; body: ArrayBuffer }[] = [];
    const client = createApiClient({
      baseUrl: 'https://example.com',
      retryPolicy: 'none',
      fetch: async (input) => {
        const request = new Request(input);
        requests.push({
          encoding: request.headers.get('Content-Encoding'),
          body: await request.arrayBuffer(),
        });
        return responses.shift() ?? Response.json({});
      },
      ...config,
    });
    const post = (body: unknown, headers: Record<string, string> = {}) =>
      client.post({
        url: '/test',
        body,
        headers: { 'Content-Type': 'application/json', ...headers },
      });
    return { post, requests };
  }

  it('gzips a body of at least 32 KiB and keeps its Content-Type', async () => {
    let contentType: string | null = null;
    let body = new ArrayBuffer(0);
    const client = createApiClient({
      baseUrl: 'https://example.com',
      fetch: async (input) => {
        const request = new Request(input);
        contentType = request.headers.get('Content-Type');
        expect(request.headers.get('Content-Encoding')).toBe('gzip');
        body = await request.arrayBuffer();
        return Response.json({});
      },
    });

    await client.post({
      url: '/test',
      body: largeBody,
      headers: { 'Content-Type': 'application/json' },
    });

    expect(contentType).toBe('application/json');
    expect(body.byteLength).toBeLessThan(1024);
    expect(JSON.parse(await gunzip(body))).toEqual(largeBody);
  });

  it('sends a body under 32 KiB as is', async () => {
    const { post, requests } = recordingClient();
    await post({ value: 'small' });
    expect(requests[0]!.encoding).toBeNull();
    expect(new TextDecoder().decode(requests[0]!.body)).toBe(
      '{"value":"small"}'
    );
  });

  it('leaves a body that already has a Content-Encoding alone', async () => {
    const { post, requests } = recordingClient();
    await post(largeBody, { 'Content-Encoding': 'identity' });
    expect(requests[0]!.encoding).toBe('identity');
    expect(new TextDecoder().decode(requests[0]!.body)).toBe(
      JSON.stringify(largeBody)
    );
  });

  it('sends plain bodies when compression is false or CompressionStream is missing', async () => {
    const disabled = recordingClient([], { compression: false });
    await disabled.post(largeBody);
    vi.stubGlobal('CompressionStream', undefined);
    const unsupported = recordingClient();
    await unsupported.post(largeBody);

    expect(disabled.requests[0]!.encoding).toBeNull();
    expect(unsupported.requests[0]!.encoding).toBeNull();
  });

  it('compresses once and retries with the same gzipped bytes', async () => {
    let compressions = 0;
    vi.stubGlobal(
      'CompressionStream',
      class extends CompressionStream {
        constructor(format: CompressionFormat) {
          super(format);
          compressions++;
        }
      }
    );
    const { post, requests } = recordingClient(
      [new Response(null, { status: 429, headers: { 'Retry-After': '0' } })],
      { retryPolicy: 'exponential' }
    );

    await post(largeBody);

    expect(compressions).toBe(1);
    expect(requests.map((request) => request.encoding)).toEqual([
      'gzip',
      'gzip',
    ]);
    expect(requests[1]!.body).toEqual(requests[0]!.body);
  });

  it.each([
    ['415', () => new Response(null, { status: 415 })],
    [
      '400 invalid_content_encoding',
      () =>
        Response.json({ code: 'invalid_content_encoding' }, { status: 400 }),
    ],
  ])('resends the uncompressed body once after a %s', async (_, rejection) => {
    const { post, requests } = recordingClient([rejection(), rejection()]);

    const result = await post(largeBody);

    expect(result.response.status).toBe(rejection().status);
    expect(requests.map((request) => request.encoding)).toEqual(['gzip', null]);
    expect(new TextDecoder().decode(requests[1]!.body)).toBe(
      JSON.stringify(largeBody)
    );
  });

  it('does not read or compress the body once the caller aborted', async () => {
    let compressions = 0;
    vi.stubGlobal(
      'CompressionStream',
      class extends CompressionStream {
        constructor(format: CompressionFormat) {
          super(format);
          compressions++;
        }
      }
    );
    const reason = new Error('caller gave up');
    const controller = new AbortController();
    controller.abort(reason);
    const fetchMock = vi.fn<typeof fetch>();
    const client = createApiClient({
      baseUrl: 'https://example.com',
      fetch: fetchMock,
    });

    await expect(
      client.post({
        url: '/test',
        body: largeBody,
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
      })
    ).resolves.toMatchObject({ error: reason });
    expect(compressions).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('stops compressing when the caller aborts mid-compression', async () => {
    const reason = new Error('caller gave up');
    const controller = new AbortController();
    vi.stubGlobal(
      'CompressionStream',
      class extends CompressionStream {
        constructor(format: CompressionFormat) {
          super(format);
          controller.abort(reason);
        }
      }
    );
    const fetchMock = vi.fn<typeof fetch>();
    const client = createApiClient({
      baseUrl: 'https://example.com',
      fetch: fetchMock,
    });

    await expect(
      client.post({
        url: '/test',
        body: largeBody,
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
      })
    ).resolves.toMatchObject({ error: reason });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not resend after a 400 with another code', async () => {
    const { post, requests } = recordingClient([
      Response.json({ code: 'invalid_request' }, { status: 400 }),
    ]);

    const result = await post(largeBody);

    expect(result.response.status).toBe(400);
    expect(requests).toHaveLength(1);
  });
});

describe('isTransientApiError', () => {
  it.each([408, 423, 425, 429, 500, 502, 503, 504])(
    'treats status %i as transient',
    (status) => {
      expect(isTransientApiError(new ApiError('x', status))).toBe(true);
    }
  );

  it.each(['deletion_cleanup_failed', 'project_created_indexing_failed'])(
    'does not suggest retrying committed writes after %s',
    (code) => {
      expect(isTransientApiError(new ApiError('committed', 500, code))).toBe(
        false
      );
    }
  );

  it('uses the status for other codes', () => {
    expect(
      isTransientApiError(new ApiError('x', 500, 'upload_incomplete'))
    ).toBe(true);
    expect(isTransientApiError(new ApiError('x', 503, 'brand_new'))).toBe(true);
    expect(isTransientApiError(new ApiError('x', 400, 'not_ready'))).toBe(
      false
    );
  });

  it.each([400, 401, 402, 403, 404, 409, 413, 501])(
    'treats status %i as permanent',
    (status) => {
      expect(isTransientApiError(new ApiError('x', status))).toBe(false);
    }
  );

  it('does not classify errors that are not ApiErrors', () => {
    expect(isTransientApiError(new TypeError('fetch failed'))).toBe(false);
    expect(isTransientApiError('boom')).toBe(false);
  });
});

describe('putFileUpload', () => {
  const upload = {
    url: 'https://bucket.example.com/staged?X-Amz-Signature=sig',
    headers: { 'x-amz-checksum-sha256': 'checksum' },
    expiresAt: '2099-01-01T00:00:00.000Z',
  };
  const expiresInMs = (ms: number) =>
    vi.useFakeTimers({ now: Date.parse(upload.expiresAt) - ms });
  const neverResponds = vi.fn<typeof fetch>(
    (input, init) =>
      new Promise((_, reject) => {
        const { signal } = new Request(input, init);
        signal.addEventListener('abort', () => reject(signal.reason));
      })
  );

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    neverResponds.mockClear();
  });

  it('PUTs the bytes with the presigned headers and no API credentials', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await putFileUpload(upload, new Uint8Array([1, 2, 3]));

    const request = new Request(...fetchMock.mock.calls[0]!);
    expect(request.method).toBe('PUT');
    expect(request.url).toBe(upload.url);
    expect(request.headers.get('x-amz-checksum-sha256')).toBe('checksum');
    expect(request.headers.has('authorization')).toBe(false);
    expect(new Uint8Array(await request.arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3])
    );
  });

  it('never gzips the bytes', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const bytes = new Uint8Array(64 * 1024);

    await putFileUpload(upload, bytes);

    const request = new Request(...fetchMock.mock.calls[0]!);
    expect(request.headers.has('content-encoding')).toBe(false);
    expect(new Uint8Array(await request.arrayBuffer())).toEqual(bytes);
  });

  it('PUTs through the given fetch and retry policy', async () => {
    const globalFetch = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', globalFetch);
    const configuredFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 503 }));

    await expect(
      putFileUpload(upload, new Uint8Array([1]), {
        fetch: configuredFetch,
        retryPolicy: 'none',
      })
    ).rejects.toMatchObject({ status: 503 });
    expect(configuredFetch).toHaveBeenCalledOnce();
    expect(globalFetch).not.toHaveBeenCalled();
  });

  it('times out when the presigned URL expires', async () => {
    expiresInMs(2000);
    vi.stubGlobal('fetch', neverResponds);

    const put = putFileUpload(upload, new Uint8Array([1]));
    const settled = expect(put).rejects.toThrow(
      'Request timed out after 2000ms'
    );
    await vi.advanceTimersByTimeAsync(2000);
    await settled;
    expect(neverResponds).toHaveBeenCalledOnce();
  });

  it('outlasts the default request timeout when the caller sets none', async () => {
    expiresInMs(120_000);
    vi.stubGlobal('fetch', neverResponds);
    const settled = vi.fn();

    const put = putFileUpload(upload, new Uint8Array([1]));
    put.catch(settled);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(settled).not.toHaveBeenCalled();
    const rejected = expect(put).rejects.toThrow(
      'Request timed out after 120000ms'
    );
    await vi.advanceTimersByTimeAsync(60_000);
    await rejected;
  });

  it("times out after the caller's timeout when that is before the URL expires", async () => {
    expiresInMs(2000);
    vi.stubGlobal('fetch', neverResponds);

    const put = putFileUpload(upload, new Uint8Array([1]), { timeoutMs: 50 });
    const settled = expect(put).rejects.toThrow('Request timed out after 50ms');
    await vi.advanceTimersByTimeAsync(50);
    await settled;
  });

  it('stops retrying when the URL expires during a backoff, reporting the last response', async () => {
    expiresInMs(300);
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);

    const put = putFileUpload(upload, new Uint8Array([1]));
    const settled = expect(put).rejects.toThrow(
      'File upload failed with HTTP 503'
    );
    // The first backoff is 500ms, so the URL expires before the second attempt.
    await vi.advanceTimersByTimeAsync(300);
    await settled;
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('throws an ApiError with the HTTP status when storage rejects the PUT', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response(null, { status: 403 }))
    );

    await expect(
      putFileUpload(upload, new Uint8Array([1]))
    ).rejects.toMatchObject({ name: 'ApiError', status: 403 });
  });
});

describe('fetchFileDownload', () => {
  const downloadUrl = 'https://bucket.example.com/file?X-Amz-Signature=sig';

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('streams the file without API credentials', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(new Uint8Array([1, 2, 3])));
    vi.stubGlobal('fetch', fetchMock);

    const stream = await fetchFileDownload(downloadUrl);

    expect(new Uint8Array(await new Response(stream).arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3])
    );
    const request = new Request(...fetchMock.mock.calls[0]!);
    expect(request.method).toBe('GET');
    expect(request.url).toBe(downloadUrl);
    expect(request.headers.has('authorization')).toBe(false);
  });

  it('throws an ApiError with the HTTP status when storage rejects the GET', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response(null, { status: 403 }))
    );

    await expect(fetchFileDownload(downloadUrl)).rejects.toMatchObject({
      name: 'ApiError',
      status: 403,
    });
  });

  it('fails a download whose body sends nothing for the request timeout', async () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => controller.enqueue(new Uint8Array([1])),
      cancel,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(new Response(body))
    );

    const reader = (await fetchFileDownload(downloadUrl)).getReader();
    expect((await reader.read()).value).toEqual(new Uint8Array([1]));
    const stalled = expect(reader.read()).rejects.toThrow(
      `File download stalled for ${DEFAULT_TIMEOUT_MS}ms`
    );
    await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS);
    await stalled;
    expect(cancel).toHaveBeenCalledOnce();
  });
});

describe('batch helpers', () => {
  it('uses chunk-100 by default and preserves item order', async () => {
    const items = Array.from({ length: 205 }, (_, index) => index);
    const batches = createBatches(items, DEFAULT_BATCH_SIZE);
    const result = await processBatches(items, async (batch) => batch);

    expect(batches.map(({ length }) => length)).toEqual([100, 100, 5]);
    expect(result).toEqual(items);
  });

  it('closes a batch before its JSON passes maxBytes, and gives an item over it a batch of its own', () => {
    const items = ['aa', 'bb', 'c'.repeat(20), 'dd', 'ee', 'ff'];

    const batches = createBatches(items, DEFAULT_BATCH_SIZE, 12);

    expect(batches).toEqual([
      ['aa', 'bb'],
      ['c'.repeat(20)],
      ['dd', 'ee'],
      ['ff'],
    ]);
    for (const batch of [batches[0], batches[2], batches[3]]) {
      expect(JSON.stringify(batch).length).toBeLessThanOrEqual(12);
    }
  });

  it('keeps each batch within the request body limit unless maxBytes says otherwise', async () => {
    const items = Array.from({ length: 3 }, () => 'x'.repeat(1_500_000));
    const sizes = (options?: { maxBytes: number }) =>
      processBatches(items, async (batch) => [batch.length], options);

    expect(await sizes()).toEqual([2, 1]);
    expect(await sizes({ maxBytes: Infinity })).toEqual([3]);
  });

  it('measures an item with byteLength in place of its JSON', () => {
    const items = ['aa', 'bb', 'cc'];

    expect(createBatches(items, DEFAULT_BATCH_SIZE, 12)).toEqual([
      ['aa', 'bb'],
      ['cc'],
    ]);
    expect(createBatches(items, DEFAULT_BATCH_SIZE, 12, () => 1)).toEqual([
      items,
    ]);
  });

  it('runs batches sequentially when parallel is false', async () => {
    const items = Array.from({ length: 5 }, (_, index) => index);
    let inFlight = 0;
    let maxInFlight = 0;

    const result = await processBatches(
      items,
      async (batch) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 0));
        inFlight -= 1;
        return batch;
      },
      { batchSize: 2, parallel: false }
    );

    expect(maxInFlight).toBe(1);
    expect(result).toEqual(items);
  });
});

describe('awaitJobs', () => {
  type JobsQuery = { jobs: Array<{ id: string }> };

  function createJobsClient(
    getResults: (ids: string[]) => Array<{ id: string; status: string }>
  ) {
    const requests: Request[] = [];
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async (input) => {
        const request = new Request(input);
        requests.push(request);
        const body = (await request.clone().json()) as JobsQuery;
        return Response.json({
          results: getResults(body.jobs.map(({ id }) => id)),
        });
      });
    const client = createApiClient({
      baseUrl: 'https://example.com',
      fetch: fetchMock,
      retryPolicy: 'none',
    });
    const readBodies = () =>
      Promise.all(
        requests.map(
          async (request) => (await request.clone().json()) as JobsQuery
        )
      );
    return { client, readBodies, requests };
  }

  it('polls queryJobs for the project through a configured client', async () => {
    const { client, readBodies, requests } = createJobsClient((ids) =>
      ids.map((id) => ({ id, status: 'completed' }))
    );

    const result = await awaitJobs(client, 'project-id', ['one']);

    expect(result).toEqual({
      complete: true,
      jobs: [{ id: 'one', status: 'completed' }],
    });
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe(
      'https://example.com/v2/projects/project-id/jobs/query'
    );
    expect(requests[0].method).toBe('POST');
    expect(requests[0].headers.get('gt-api-version')).toBe(API_VERSION);
    expect(requests[0].headers.has('gt-project-id')).toBe(false);
    expect(await readBodies()).toEqual([{ jobs: [{ id: 'one' }] }]);
  });

  it('queries more than 100 jobs in batches of 100, in order', async () => {
    const jobIds = Array.from({ length: 205 }, (_, index) => `job-${index}`);
    const { client, readBodies } = createJobsClient((ids) =>
      ids.map((id) => ({ id, status: 'completed' }))
    );

    const result = await awaitJobs(client, 'project-id', jobIds);

    const bodies = await readBodies();
    expect(bodies.map(({ jobs }) => jobs.length)).toEqual([100, 100, 5]);
    expect(bodies.flatMap(({ jobs }) => jobs.map(({ id }) => id))).toEqual(
      jobIds
    );
    expect(result.complete).toBe(true);
    expect(result.jobs.map(({ id }) => id)).toEqual(jobIds);
  });

  it('sends each duplicated job ID once', async () => {
    const { client, readBodies } = createJobsClient((ids) =>
      ids.map((id) => ({ id, status: 'completed' }))
    );

    const result = await awaitJobs(client, 'project-id', ['one', 'one']);

    expect(await readBodies()).toEqual([{ jobs: [{ id: 'one' }] }]);
    expect(result.jobs).toEqual([{ id: 'one', status: 'completed' }]);
  });

  // A copied Request follows the caller's signal only weakly, so a garbage
  // collection can drop its abort; the transport also passes the signal in init.
  function signalOf(init: RequestInit | undefined): AbortSignal {
    if (!init?.signal)
      throw new Error('Expected the transport to pass a signal');
    return init.signal;
  }

  // The first batch of 100 answers; the second (job-100) answers with `failBatch`.
  function createMixedBatchClient(
    failBatch: (request: Request, signal: AbortSignal) => Promise<Response>
  ) {
    return createApiClient({
      baseUrl: 'https://example.com',
      fetch: async (input, init) => {
        const request = new Request(input);
        const { jobs } = (await request.clone().json()) as JobsQuery;
        if (jobs.length < 100) return failBatch(request, signalOf(init));
        return Response.json({
          results: jobs.map(({ id }) => ({ id, status: 'completed' })),
        });
      },
      retryPolicy: 'none',
    });
  }
  const jobIds101 = Array.from({ length: 101 }, (_, index) => `job-${index}`);

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // AbortSignal.timeout runs on Node's internal timers, which fake timers do
  // not replace: the test aborts the poll itself once it has passed the deadline.
  function controlPollTimeout() {
    vi.useFakeTimers();
    const poll = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(poll.signal);
    return poll;
  }

  it('keeps the statuses of batches that loaded when another batch fails at the deadline', async () => {
    const poll = controlPollTimeout();
    const client = createMixedBatchClient(
      (_request, signal) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        })
    );

    const onPoll = vi.fn();
    const result = awaitJobs(client, 'project-id', jobIds101, {
      timeoutSeconds: 0.05,
      onPoll,
    });
    // The first batch loads before the deadline; the second fails after it.
    await vi.advanceTimersByTimeAsync(50);
    poll.abort(new DOMException('The operation timed out.', 'TimeoutError'));

    expect(await result).toEqual({
      complete: false,
      jobs: [
        ...jobIds101.slice(0, 100).map((id) => ({ id, status: 'completed' })),
        { id: 'job-100', status: 'unknown' },
      ],
    });
    expect(onPoll.mock.calls).toEqual([
      [jobIds101.slice(0, 100).map((id) => ({ id, status: 'completed' }))],
    ]);
  });

  it('throws an error from one batch while another batch runs into the deadline', async () => {
    const client = createApiClient({
      baseUrl: 'https://example.com',
      fetch: async (input, init) => {
        const request = new Request(input);
        const { jobs } = (await request.clone().json()) as JobsQuery;
        if (jobs.length < 100) {
          return Response.json(
            { error: 'boom', code: 'permission_missing' },
            { status: 403 }
          );
        }
        const signal = signalOf(init);
        return new Promise((_, reject) => {
          signal.addEventListener('abort', () =>
            setTimeout(() => reject(signal.reason), 10)
          );
        });
      },
      retryPolicy: 'none',
    });

    await expect(
      awaitJobs(client, 'project-id', jobIds101, { timeoutSeconds: 0.05 })
    ).rejects.toThrow('boom');
  });

  it('reports the statuses the other batches returned before it throws', async () => {
    const client = createMixedBatchClient(async () =>
      Response.json(
        { error: 'boom', code: 'permission_missing' },
        { status: 403 }
      )
    );
    const onPoll = vi.fn();

    await expect(
      awaitJobs(client, 'project-id', jobIds101, { onPoll })
    ).rejects.toThrow('boom');
    expect(onPoll).toHaveBeenCalledExactlyOnceWith(
      jobIds101.slice(0, 100).map((id) => ({ id, status: 'completed' }))
    );
  });

  it('keeps polling a batch through transient failures', async () => {
    let failures = 2;
    const client = createMixedBatchClient(async (request) => {
      const { jobs } = (await request.clone().json()) as JobsQuery;
      if (failures-- > 0) {
        return Response.json(
          { error: 'Service unavailable', code: 'unavailable' },
          { status: 503 }
        );
      }
      return Response.json({
        results: jobs.map(({ id }) => ({ id, status: 'completed' })),
      });
    });
    const onPoll = vi.fn();

    const result = await awaitJobs(client, 'project-id', jobIds101, {
      onPoll,
      pollingIntervalSeconds: 0,
    });

    expect(result.complete).toBe(true);
    expect(result.jobs).toEqual(
      jobIds101.map((id) => ({ id, status: 'completed' }))
    );
    expect(onPoll.mock.calls.map(([statuses]) => statuses.length)).toEqual([
      100, 0, 1,
    ]);
  });

  it('polls a rate-limited batch again only after its Retry-After', async () => {
    const requestTimes: number[] = [];
    let limited = true;
    const client = createMixedBatchClient(async (request) => {
      requestTimes.push(Date.now());
      const { jobs } = (await request.clone().json()) as JobsQuery;
      if (limited) {
        limited = false;
        return Response.json(
          { error: 'Too many requests', code: 'rate_limited' },
          { status: 429, headers: { 'Retry-After': '0.2' } }
        );
      }
      return Response.json({
        results: jobs.map(({ id }) => ({ id, status: 'completed' })),
      });
    });

    const result = await awaitJobs(client, 'project-id', jobIds101, {
      pollingIntervalSeconds: 0,
    });

    expect(result.complete).toBe(true);
    expect(requestTimes).toHaveLength(2);
    expect(requestTimes[1] - requestTimes[0]).toBeGreaterThanOrEqual(190);
  });

  it('throws a batch error that came before another batch ran into the deadline', async () => {
    const client = createApiClient({
      baseUrl: 'https://example.com',
      fetch: async (input, init) => {
        const { jobs } = (await new Request(input).json()) as JobsQuery;
        // Fails at once, long before the poll times out.
        if (jobs.length < 100) {
          return new Response('not json', {
            headers: { 'Content-Type': 'application/json' },
          });
        }
        const signal = signalOf(init);
        return new Promise((_, reject) => {
          signal.addEventListener('abort', () =>
            setTimeout(() => reject(signal.reason), 10)
          );
        });
      },
      retryPolicy: 'none',
    });

    // A success that does not decode is an ApiError with its status.
    await expect(
      awaitJobs(client, 'project-id', jobIds101, { timeoutSeconds: 0.05 })
    ).rejects.toMatchObject({ name: 'ApiError', status: 200 });
  });

  it("keeps sibling batches' statuses when a custom fetch rejects the poll's timeout with its own error", async () => {
    const poll = controlPollTimeout();
    const client = createMixedBatchClient(
      (_request, signal) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () =>
            reject(new DOMException('The operation was aborted.', 'AbortError'))
          );
        })
    );
    const onPoll = vi.fn();

    const result = awaitJobs(client, 'project-id', jobIds101, {
      onPoll,
      timeoutSeconds: 0.05,
    });
    await vi.advanceTimersByTimeAsync(50);
    poll.abort(new DOMException('The operation timed out.', 'TimeoutError'));

    expect((await result).complete).toBe(false);
    expect(onPoll.mock.calls).toEqual([
      [jobIds101.slice(0, 100).map((id) => ({ id, status: 'completed' }))],
    ]);
  });

  it('reports each poll through onPoll until every job is terminal', async () => {
    const statuses = ['processing', 'completed'];
    const { client, requests } = createJobsClient((ids) =>
      ids.map((id) => ({ id, status: statuses[requests.length - 1] }))
    );
    const onPoll = vi.fn();

    const result = await awaitJobs(client, 'project-id', ['one'], {
      onPoll,
      pollingIntervalSeconds: 0,
    });

    expect(onPoll.mock.calls).toEqual([
      [[{ id: 'one', status: 'processing' }]],
      [[{ id: 'one', status: 'completed' }]],
    ]);
    expect(result).toEqual({
      complete: true,
      jobs: [{ id: 'one', status: 'completed' }],
    });
  });

  it('treats not_found as terminal', async () => {
    const { client, requests } = createJobsClient((ids) =>
      ids.map((id) => ({ id, status: 'not_found' }))
    );

    const result = await awaitJobs(client, 'project-id', ['one'], {
      pollingIntervalSeconds: 0,
    });

    expect(result).toEqual({
      complete: true,
      jobs: [{ id: 'one', status: 'not_found' }],
    });
    expect(requests).toHaveLength(1);
  });

  it('reports never-polled jobs as unknown when the deadline expires', async () => {
    const { client, requests } = createJobsClient(() => []);

    const result = await awaitJobs(client, 'project-id', ['one'], {
      timeoutSeconds: 0,
    });

    expect(result).toEqual({
      complete: false,
      jobs: [{ id: 'one', status: 'unknown' }],
    });
    expect(requests).toHaveLength(0);
  });

  it('ignores a response that arrives after the deadline', async () => {
    const client = createApiClient({
      baseUrl: 'https://example.com',
      fetch: () =>
        new Promise((resolve) =>
          setTimeout(
            () =>
              resolve(
                Response.json({ results: [{ id: 'one', status: 'completed' }] })
              ),
            30
          )
        ),
      retryPolicy: 'none',
    });

    const result = await awaitJobs(client, 'project-id', ['one'], {
      timeoutSeconds: 0.01,
    });

    expect(result).toEqual({
      complete: false,
      jobs: [{ id: 'one', status: 'unknown' }],
    });
  });

  it('throws when the response has no result for a requested job', async () => {
    const { client } = createJobsClient(() => [
      { id: 'one', status: 'completed' },
    ]);

    await expect(
      awaitJobs(client, 'project-id', ['one', 'two'], {
        pollingIntervalSeconds: 0,
      })
    ).rejects.toThrow('Job status response has no result for job IDs: two');
  });

  it('completes without a request for an empty job list', async () => {
    const { client, requests } = createJobsClient(() => []);

    await expect(awaitJobs(client, 'project-id', [])).resolves.toEqual({
      complete: true,
      jobs: [],
    });
    expect(requests).toHaveLength(0);
  });
});

describe('paginate', () => {
  const project = (id: string) => ({ id, name: id, orgId: 'o', orgName: 'O' });

  function createListClient(pages: Record<string, unknown>) {
    const urls: URL[] = [];
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async (input) => {
        const url = new URL(new Request(input).url);
        urls.push(url);
        return Response.json(pages[url.searchParams.get('cursor') ?? '']);
      });
    const client = createApiClient({
      baseUrl: 'https://example.com',
      fetch: fetchMock,
      retryPolicy: 'none',
    });
    return { client, urls };
  }

  it('follows nextCursor and forwards the other query options', async () => {
    const { client, urls } = createListClient({
      '': { items: [project('p1'), project('p2')], nextCursor: 'c1' },
      c1: { items: [project('p3')], nextCursor: null },
    });
    const ids: string[] = [];

    for await (const item of paginate(listProjects, {
      client,
      query: { limit: 2 },
    })) {
      ids.push(item.id);
    }

    expect(ids).toEqual(['p1', 'p2', 'p3']);
    expect(urls.map((url) => url.search)).toEqual([
      '?limit=2',
      '?limit=2&cursor=c1',
    ]);
  });

  it('resumes from a supplied cursor', async () => {
    const { client, urls } = createListClient({
      c1: { items: [project('p3')], nextCursor: null },
    });
    const ids: string[] = [];

    for await (const item of paginate(listProjects, {
      client,
      query: { cursor: 'c1' },
    })) {
      ids.push(item.id);
    }

    expect(ids).toEqual(['p3']);
    expect(urls.map((url) => url.searchParams.get('cursor'))).toEqual(['c1']);
  });

  it('requests the next page only when iteration continues', async () => {
    const { client, urls } = createListClient({
      '': { items: [project('p1')], nextCursor: 'c1' },
    });

    for await (const item of paginate(listProjects, { client })) {
      expect(item.id).toBe('p1');
      break;
    }

    expect(urls).toHaveLength(1);
  });

  it('throws an ApiError when a page request fails', async () => {
    const client = createApiClient({
      baseUrl: 'https://example.com',
      fetch: async () => Response.json({ error: 'nope' }, { status: 403 }),
      retryPolicy: 'none',
    });

    await expect(paginate(listProjects, { client }).next()).rejects.toEqual(
      new ApiError('nope', 403)
    );
  });
});

describe('the SDK client', () => {
  const recordRequests = (respond: () => Response) => {
    const requests: Request[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      requests.push(new Request(input, init));
      return respond();
    });
    return { requests, fetchMock };
  };
  const createClient = (respond: () => Response) => {
    const { requests, fetchMock } = recordRequests(respond);
    const client = createApiClient({
      apiKey: 'secret',
      // A trailing slash, which the request URL must not double.
      baseUrl: 'https://example.com/',
      fetch: fetchMock,
      retryPolicy: 'none',
    });
    return { client, requests };
  };

  it('escapes path values and repeats an array query parameter', async () => {
    const { client, requests } = createClient(() =>
      Response.json({ items: [], nextCursor: null })
    );

    await listBranches({
      client,
      path: { projectId: 'proj/1' },
      query: { name: ['main', 'a b'], limit: 5, cursor: undefined },
    });

    expect(requests[0]?.url).toBe(
      'https://example.com/v2/projects/proj%2F1/branches?name=main&name=a+b&limit=5'
    );
    expect(requests[0]?.method).toBe('GET');
    // A request without a body declares no content type.
    expect(requests[0]?.headers.has('Content-Type')).toBe(false);
  });

  it('sends a JSON body with the content type the operation sets', async () => {
    const { client, requests } = createClient(() => Response.json({}));

    await translateContent({
      client,
      path: { projectId: 'project-1' },
      body: { targetLocale: 'es', metadata: {}, requests: [{ source: 'Hi' }] },
    });

    expect(requests[0]?.method).toBe('POST');
    expect(requests[0]?.headers.get('Content-Type')).toBe('application/json');
    expect(await requests[0]?.json()).toEqual({
      targetLocale: 'es',
      metadata: {},
      requests: [{ source: 'Hi' }],
    });
  });

  it('removes a client header when a call sets it to null', async () => {
    const { client, requests } = createClient(() => Response.json({}));

    await client.get({ url: '/test', headers: { Authorization: null } });

    expect(requests[0]?.headers.has('Authorization')).toBe(false);
    expect(requests[0]?.headers.get('gt-api-version')).toBe(API_VERSION);
  });

  it.each([
    ['a failed response', 404],
    ['a success', 200],
  ])(
    'send() gives the response of %s unread, and sends a raw body as it is',
    async (_, status) => {
      const { client, requests } = createClient(
        () => new Response('not json', { status })
      );

      const response = await client.send({
        method: 'POST',
        // No leading slash: it must not continue the host name.
        url: 'raw',
        body: 'a=1',
        headers: { 'Content-Type': 'text/plain' },
      });

      expect(requests[0]?.url).toBe('https://example.com/raw');
      expect(await requests[0]?.text()).toBe('a=1');
      expect(response.status).toBe(status);
      expect(response.bodyUsed).toBe(false);
      expect(await response.text()).toBe('not json');
    }
  );

  it('sends a bigint in a JSON body as its digits', async () => {
    const { client, requests } = createClient(() => Response.json({}));

    await client.post({ url: '/test', body: { size: 2n ** 64n } });

    expect(await requests[0]?.text()).toBe('{"size":"18446744073709551616"}');
    expect(requests[0]?.headers.get('Content-Type')).toBe('application/json');
  });

  it('gives a success no error key and a failure no data key', async () => {
    const success = await createClient(() =>
      Response.json({ ok: true })
    ).client.get({ url: '/test' });
    const failure = await createClient(() =>
      Response.json({ error: 'gone' }, { status: 404 })
    ).client.get({ url: '/test' });

    expect(Object.keys(success).sort()).toEqual([
      'data',
      'request',
      'response',
    ]);
    expect(Object.keys(failure).sort()).toEqual([
      'error',
      'request',
      'response',
    ]);
  });

  it('keeps braces in a URL that have no path value', async () => {
    const { client, requests } = createClient(() => Response.json({}));

    await client.send({ method: 'GET', url: '/v2/projects?name={release}' });

    expect(requests[0]?.url).toBe(
      'https://example.com/v2/projects?name={release}'
    );
  });

  it.each([
    ['no body', null],
    ['the JSON body null', 'null'],
    ['the JSON body false', 'false'],
  ])('gives a failed response with %s a truthy error', async (_, body) => {
    const { client } = createClient(() => new Response(body, { status: 404 }));

    const result = await client.get({ url: '/test' });

    expect(result.data).toBeUndefined();
    expect(result.error).toEqual({});
    await expect(
      client.get({ url: '/test', throwOnError: true })
    ).rejects.toMatchObject({ name: 'ApiError', status: 404 });
  });

  it('keeps the status and the 429 delay when the error body cannot be read', async () => {
    const { client } = createClient(
      () =>
        new Response(
          new ReadableStream({
            start: (controller) => controller.error(new Error('reset')),
          }),
          { status: 429, headers: { 'Retry-After': '2' } }
        )
    );

    await expect(
      client.get({ url: '/test', throwOnError: true })
    ).rejects.toMatchObject({
      name: 'ApiError',
      status: 429,
      retryAfterMs: 2000,
    });
  });
});

describe('createDirectApiClient', () => {
  it('sends a request once, where createApiClient would retry it', async () => {
    const unavailable = vi.fn<typeof fetch>(
      async () => new Response('unavailable', { status: 503 })
    );
    const client = createDirectApiClient({
      apiKey: 'secret',
      baseUrl: 'https://example.com',
      fetch: unavailable,
      timeoutMs: 1_000,
    });

    const result = await client.get({ url: '/test' });

    expect(unavailable).toHaveBeenCalledOnce();
    expect(result.response?.status).toBe(503);
    const [input, init] = unavailable.mock.calls[0] ?? [];
    const request = new Request(input ?? '', init);
    expect(request.headers.get('Authorization')).toBe('Bearer secret');
    expect(request.headers.get('gt-api-version')).toBe(API_VERSION);
  });
});
