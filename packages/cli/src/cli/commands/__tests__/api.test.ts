import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { writeOAuthTokens } from '@generaltranslation/auth/internal';
import { handleApiCommand } from '../api.js';

const temporaryDirectories: string[] = [];
const originalProjectId = process.env.GT_PROJECT_ID;

type OutputChunk = string | Uint8Array;

function outputText(chunks: OutputChunk[]): string {
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString();
}

function writeInput(content: string): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-api-test-'));
  temporaryDirectories.push(directory);
  const inputPath = path.join(directory, 'body.json');
  fs.writeFileSync(inputPath, content);
  return inputPath;
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { force: true, recursive: true });
  }
  if (originalProjectId === undefined) {
    delete process.env.GT_PROJECT_ID;
  } else {
    process.env.GT_PROJECT_ID = originalProjectId;
  }
});

describe('gt api', () => {
  it('passes the method, headers, and raw body to a normalized endpoint', async () => {
    const responseBody = '{\n  "ok": true\n}';
    const requestBody = '{"message":"hello"}';
    const fetchMock = vi.fn<typeof fetch>(async (request) => {
      expect(new URL(request.url).pathname).toBe('/v2/example');
      expect(request.method).toBe('POST');
      expect(request.headers.get('authorization')).toBe('Bearer api-key');
      expect(request.headers.get('gt-project-id')).toBe('project-id');
      expect(request.headers.get('x-test')).toBe('value, second');
      expect(request.headers.get('content-type')).toBe('application/json');
      expect(await request.text()).toBe(requestBody);
      return new Response(responseBody, {
        headers: { 'Content-Type': 'application/json' },
      });
    });
    const stdout: OutputChunk[] = [];

    await handleApiCommand(
      'v2/example',
      {
        apiKey: 'api-key',
        header: ['X-Test: value', 'X-Test: second'],
        input: writeInput(requestBody),
        method: 'post',
        projectId: 'project-id',
      },
      {
        fetch: fetchMock,
        writeStdout: (output) => stdout.push(output),
      }
    );

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(outputText(stdout)).toBe(responseBody);
  });

  it('sends the signed-in user token when no API key is configured', async () => {
    const stateHome = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-api-auth-'));
    temporaryDirectories.push(stateHome);
    vi.stubEnv('GT_API_KEY', undefined);
    vi.stubEnv('XDG_STATE_HOME', stateHome);
    vi.stubEnv('XDG_CONFIG_HOME', path.join(stateHome, 'config'));
    await writeOAuthTokens(
      {
        accessToken: 'user-access-token',
        expiresAt: Date.now() + 3_600_000,
        refreshToken: 'refresh-1',
        resource: 'https://api.gtx.dev/',
        scope: 'openid',
        tokenType: 'Bearer',
        subject: 'user-1',
      },
      'https://dash.generaltranslation.com/api/auth'
    );
    const fetchMock = vi.fn<typeof fetch>(async (request) => {
      expect(new Request(request).headers.get('authorization')).toBe(
        'Bearer user-access-token'
      );
      return new Response('{}', {
        headers: { 'Content-Type': 'application/json' },
      });
    });

    await handleApiCommand(
      'v2/example',
      { method: 'get', projectId: 'project-id' },
      { fetch: fetchMock, writeStdout: () => undefined }
    );

    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('does not validate translation settings for raw API requests', async () => {
    const configPath = writeInput(
      JSON.stringify({
        baseUrl: 'https://api.example',
        defaultLocale: 'not a locale',
        locales: ['also invalid'],
        projectId: 'config-project',
      })
    );
    const fetchMock = vi.fn<typeof fetch>(async (request) => {
      expect(request.url).toBe('https://api.example/v2/example');
      expect(request.headers.get('gt-project-id')).toBe('config-project');
      return new Response('{}');
    });

    await handleApiCommand(
      '/v2/example',
      {
        apiKey: 'api-key',
        config: configPath,
        method: 'GET',
      },
      {
        fetch: fetchMock,
        writeStdout: () => undefined,
      }
    );

    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('keeps a gt-project-id header the caller passes and sends none without a project', async () => {
    vi.stubEnv('GT_PROJECT_ID', undefined);
    const projectIds: Array<string | null> = [];
    const fetchMock = vi.fn<typeof fetch>(async (request) => {
      projectIds.push(new Request(request).headers.get('gt-project-id'));
      return new Response('{}');
    });
    const dependencies = { fetch: fetchMock, writeStdout: () => undefined };
    const config = writeInput('{}');

    await handleApiCommand(
      'v1/integrations/plugins/figma/info',
      {
        apiKey: 'api-key',
        config,
        header: ['GT-Project-Id: header-project'],
        method: 'post',
        projectId: 'flag-project',
      },
      dependencies
    );
    await handleApiCommand(
      'v2/projects',
      { apiKey: 'api-key', config, method: 'get' },
      dependencies
    );

    expect(projectIds).toEqual(['header-project', null]);
  });

  it('rejects a project ID that conflicts with the configuration', async () => {
    const configPath = writeInput(
      JSON.stringify({
        baseUrl: 'https://api.example',
        projectId: 'config-project',
      })
    );
    const fetchMock = vi.fn<typeof fetch>();
    const stderr: string[] = [];
    const exit = vi.fn((code: number): never => {
      throw new Error(`exit ${code}`);
    });

    await expect(
      handleApiCommand(
        '/v2/project',
        {
          apiKey: 'api-key',
          config: configPath,
          method: 'DELETE',
          projectId: 'flag-project',
        },
        {
          exit,
          fetch: fetchMock,
          writeStderr: (output) => stderr.push(output),
        }
      )
    ).rejects.toThrow('exit 1');

    expect(stderr.join('')).toContain('The project IDs do not match');
    expect(stderr.join('')).toContain('Configuration: config-project');
    expect(stderr.join('')).toContain('--project-id: flag-project');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects an environment project ID that conflicts with the configuration', async () => {
    process.env.GT_PROJECT_ID = 'environment-project';
    const configPath = writeInput(
      JSON.stringify({
        baseUrl: 'https://api.example',
        projectId: 'config-project',
      })
    );
    const fetchMock = vi.fn<typeof fetch>();
    const stderr: string[] = [];
    const exit = vi.fn((code: number): never => {
      throw new Error(`exit ${code}`);
    });

    await expect(
      handleApiCommand(
        '/v2/project',
        {
          apiKey: 'api-key',
          config: configPath,
          method: 'DELETE',
        },
        {
          exit,
          fetch: fetchMock,
          writeStderr: (output) => stderr.push(output),
        }
      )
    ).rejects.toThrow('exit 1');

    expect(stderr.join('')).toContain('The project IDs do not match');
    expect(stderr.join('')).toContain('Configuration: config-project');
    expect(stderr.join('')).toContain('Environment: environment-project');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects unsupported HTTP methods before making a request', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const stderr: string[] = [];
    const exit = vi.fn((code: number): never => {
      throw new Error(`exit ${code}`);
    });

    await expect(
      handleApiCommand(
        '/v2/example',
        {
          method: 'BOGUS',
        },
        {
          exit,
          fetch: fetchMock,
          writeStderr: (output) => stderr.push(output),
        }
      )
    ).rejects.toThrow('exit 1');

    expect(stderr.join('')).toContain('The API request method is invalid');
    expect(stderr.join('')).toContain('BOGUS');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('prints the bundled OpenAPI specification', async () => {
    const stdout: OutputChunk[] = [];

    await handleApiCommand(
      undefined,
      {
        method: 'GET',
        spec: true,
      },
      {
        writeStdout: (output) => stdout.push(output),
      }
    );

    const spec = JSON.parse(outputText(stdout));
    expect(spec).toMatchObject({ openapi: '3.1.0' });
    expect(
      Object.values(spec.paths).flatMap((operations) =>
        Object.values(operations as Record<string, { 'x-internal'?: boolean }>)
      )
    ).not.toContainEqual(expect.objectContaining({ 'x-internal': true }));
    expect(Object.keys(spec.components.securitySchemes)).toEqual([
      'BearerAuth',
    ]);
  });

  it('lists every operation as a tab-separated line', async () => {
    const stdout: OutputChunk[] = [];

    await handleApiCommand(
      undefined,
      { list: true, method: 'GET' },
      { writeStdout: (output) => stdout.push(output) }
    );

    expect(outputText(stdout).split('\n')).toContain(
      'POST\t/v2/projects/{projectId}/files/query\tqueryFiles\tQuery file metadata'
    );
  });

  it.each([
    ['a concrete path', '/v2/projects/abc?x=1'],
    ['an operation ID', 'getProject'],
  ])(
    'prints one operation with references resolved for %s',
    async (_, endpoint) => {
      const stdout: OutputChunk[] = [];

      await handleApiCommand(
        endpoint,
        { method: 'GET', spec: true },
        { writeStdout: (output) => stdout.push(output) }
      );

      const output = outputText(stdout);
      expect(Object.keys(JSON.parse(output).paths)).toEqual([
        '/v2/projects/{projectId}',
      ]);
      expect(output).not.toContain('#/components/schemas/ApiVersion');
    }
  );

  it('keeps the definitions an isolated operation still refers to', async () => {
    const lookup = async (endpoint: string) => {
      const stdout: OutputChunk[] = [];
      await handleApiCommand(
        endpoint,
        { method: 'GET', spec: true },
        { writeStdout: (output) => stdout.push(output) }
      );
      return JSON.parse(outputText(stdout));
    };

    const translate = await lookup('translateContent');
    expect(JSON.stringify(translate.paths)).toContain(
      '#/components/schemas/JsonValue'
    );
    expect(translate.components.schemas.JsonValue).toBeDefined();

    const project = await lookup('getProject');
    expect(project.paths['/v2/projects/{projectId}'].get.security).toEqual([
      { BearerAuth: [] },
    ]);
    expect(project.components.securitySchemes).toEqual({
      BearerAuth: expect.objectContaining({ scheme: 'bearer' }),
    });
  });

  it('prefers an exact path over a matching path template', async () => {
    const stdout: OutputChunk[] = [];

    await handleApiCommand(
      '/v2/projects/{projectId}/jobs/query',
      { method: 'GET', spec: true },
      { writeStdout: (output) => stdout.push(output) }
    );

    expect(Object.keys(JSON.parse(outputText(stdout)).paths)).toEqual([
      '/v2/projects/{projectId}/jobs/query',
    ]);
  });

  it('points to --list when no operation matches', async () => {
    const stderr: string[] = [];
    const exit = vi.fn((code: number): never => {
      throw new Error(`exit ${code}`);
    });

    await expect(
      handleApiCommand(
        '/v2/nope',
        { method: 'GET', spec: true },
        { exit, writeStderr: (output) => stderr.push(output) }
      )
    ).rejects.toThrow('exit 1');

    expect(stderr.join('')).toContain('gt api --list');
  });

  it('preserves binary response bodies', async () => {
    const responseBody = Uint8Array.from([0, 255, 1, 128]);
    const stdout: OutputChunk[] = [];

    await handleApiCommand(
      '/v2/binary',
      {
        apiKey: 'api-key',
        method: 'GET',
        projectId: 'project-id',
      },
      {
        fetch: async () => new Response(responseBody),
        writeStdout: (output) => stdout.push(output),
      }
    );

    expect(Buffer.concat(stdout.map((chunk) => Buffer.from(chunk)))).toEqual(
      Buffer.from(responseBody)
    );
  });

  it('includes network errors when no response is received', async () => {
    const stderr: string[] = [];
    const exit = vi.fn((code: number): never => {
      throw new Error(`exit ${code}`);
    });

    await expect(
      handleApiCommand(
        '/v2/unreachable',
        {
          apiKey: 'api-key',
          method: 'GET',
          projectId: 'project-id',
        },
        {
          exit,
          fetch: async () => {
            throw new Error('getaddrinfo ENOTFOUND api.example');
          },
          writeStderr: (output) => stderr.push(output),
        }
      )
    ).rejects.toThrow('exit 1');

    expect(stderr.join('')).toContain('getaddrinfo ENOTFOUND api.example');
    expect(exit).toHaveBeenCalledOnce();
  });

  it('writes error bodies on their own line and exits once on HTTP errors', async () => {
    const responseBody = '{\n  "error": "missing"\n}';
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Promise.resolve(
        new Response(responseBody, {
          status: 404,
          statusText: 'Not Found',
        })
      )
    );
    const stdout: OutputChunk[] = [];
    const stderr: string[] = [];
    const exit = vi.fn((code: number): never => {
      throw new Error(`exit ${code}`);
    });

    await expect(
      handleApiCommand(
        '/v2/missing',
        {
          apiKey: 'api-key',
          header: [],
          method: 'GET',
          projectId: 'project-id',
        },
        {
          exit,
          fetch: fetchMock,
          writeStderr: (output) => stderr.push(output),
          writeStdout: (output) => stdout.push(output),
        }
      )
    ).rejects.toThrow('exit 1');

    expect(outputText(stdout)).toBe(`${responseBody}\n`);
    expect(stderr.join('')).toBe(
      'GET /v2/missing returned HTTP 404 Not Found\n'
    );
    expect(exit).toHaveBeenCalledOnce();
    expect(exit).toHaveBeenCalledWith(1);
  });
});
