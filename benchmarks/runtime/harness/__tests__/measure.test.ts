import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, it } from 'vitest';
import {
  checkPage,
  logsGTDiagnostic,
  measurePage,
  measurePages,
  startAll,
  startServer,
  waitUntilReady,
  type Server,
} from '../measure.ts';
import type { BuiltApp } from '../app.ts';
import type { HttpMeasure, MeasureResult } from '../types.ts';
import { translationMarker } from '../pseudoTranslate.ts';

it('stops the servers that started when a later one fails to start', async () => {
  const stopped: string[] = [];
  const starting = startAll(
    [
      async () => 'base',
      async () => {
        throw new Error('head did not start');
      },
    ],
    async (server) => {
      stopped.push(server);
    }
  );
  await expect(starting).rejects.toThrow('head did not start');
  expect(stopped).toEqual(['base']);
});

it.each([
  ['@generaltranslation/react-core Error: <N> has no count to show', true],
  ['gt-next: No locale could be determined for this request.', true],
  ['GET /gt-next/docs 200 in 12ms', false],
])('finds a GT diagnostic in %j: %s', (log, expected) => {
  expect(
    logsGTDiagnostic(log, ['@generaltranslation/react-core', 'gt-next'])
  ).toBe(expected);
});

it('fails the first page checked when the server logged a GT diagnostic at startup', async () => {
  const http = createServer((_, response) =>
    response
      .writeHead(200, { connection: 'close' })
      .end(`<p>${translationMarker}Hello</p>`)
  );
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const { port } = http.address() as AddressInfo;
  const server = {
    ref: 'head',
    origin: `http://127.0.0.1:${port}`,
    stderr: ['gt-next: No locale could be determined for this request.\n'],
    checkedLog: 0,
    diagnosticSources: ['gt-next'],
  } as unknown as Server;
  try {
    await expect(
      checkPage(server, { kind: 'http', label: 'page', path: '/', messages: 1 })
    ).rejects.toThrow('logged a GT diagnostic');
  } finally {
    http.close();
  }
});

it('fails the page whose warmup logged a GT diagnostic, not the next page', async () => {
  const servers = {
    base: { ref: 'base', stderr: [] as string[], checkedLog: 0 },
    head: { ref: 'head', stderr: [] as string[], checkedLog: 0 },
  };
  let rscRequests = 0;
  const http = createServer((request, response) => {
    if (request.url === '/t-rsc' && ++rscRequests > 2) {
      for (const server of Object.values(servers)) {
        server.stderr.push('gt-next: No locale could be determined.\n');
      }
    }
    response
      .writeHead(200, { connection: 'close' })
      .end(`<p>${translationMarker}Hello</p>`);
  });
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const { port } = http.address() as AddressInfo;
  for (const server of Object.values(servers)) {
    Object.assign(server, {
      origin: `http://127.0.0.1:${port}`,
      diagnosticSources: ['gt-next'],
    });
  }
  const page = (path: string): HttpMeasure => ({
    kind: 'http',
    label: path,
    path,
    messages: 1,
  });
  const settings = { httpPairs: 1, httpWarmup: 1, nodeSamples: 1 };
  const measure = (path: string) =>
    measurePage(
      servers as unknown as Record<'base' | 'head', Server>,
      page(path),
      settings,
      true
    );
  try {
    await expect(measure('/t-rsc')).rejects.toThrow(
      '/t-rsc logged a GT diagnostic'
    );
    await expect(measure('/t-client')).resolves.toBeDefined();
  } finally {
    http.close();
  }
});

it('probes readiness without rendering a measured page', async () => {
  const stderr: string[] = [];
  const http = createServer((request, response) => {
    if (request.url !== '/health') {
      stderr.push(`gt-next: ${request.url} could not determine a locale.\n`);
    }
    response
      .writeHead(200, { connection: 'close' })
      .end(
        request.url === '/health' ? 'token' : `<p>${translationMarker}Hello</p>`
      );
  });
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  try {
    await expect(waitUntilReady(origin, () => true, 'token')).resolves.toBe(
      true
    );
    expect(stderr).toEqual([]);
  } finally {
    http.close();
  }
});

it('fails a page whose timed responses fall back to source text', async () => {
  let headResponses = 0;
  const listeners = ['base', 'head'].map((ref) =>
    createServer((_, response) => {
      const translated = ref === 'base' || ++headResponses === 1;
      response
        .writeHead(200, { connection: 'close' })
        .end(`<p>${translated ? translationMarker : ''}Hello</p>`);
    })
  );
  const [base, head] = await Promise.all(
    listeners.map(
      (listener, index) =>
        new Promise<Server>((resolve) =>
          listener.listen(0, '127.0.0.1', () =>
            resolve({
              ref: index ? 'head' : 'base',
              origin: `http://127.0.0.1:${(listener.address() as AddressInfo).port}`,
              stderr: [],
              checkedLog: 0,
              diagnosticSources: ['gt-next'],
            } as unknown as Server)
          )
        )
    )
  );
  try {
    await expect(
      measurePage(
        { base, head },
        { kind: 'http', label: 'page', path: '/t-rsc', messages: 1 },
        { httpPairs: 2, httpWarmup: 1, nodeSamples: 1 },
        true
      )
    ).rejects.toThrow('rendered 0 of 1 messages translated on head');
  } finally {
    for (const listener of listeners) listener.close();
  }
});

it("does not take another run's server on the same port as ready", async () => {
  const http = createServer((_, response) =>
    response.writeHead(200, { connection: 'close' }).end('another-run')
  );
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  let polls = 0;
  try {
    await expect(
      waitUntilReady(origin, () => ++polls < 2, 'this-run')
    ).resolves.toBe(false);
  } finally {
    http.close();
  }
});

it('marks the pages not comparable when a server fails to start, instead of stopping the run', async () => {
  const result: MeasureResult = {
    benchmarkId: 't-rsc',
    measure: { kind: 'http', label: 'page', path: '/t-rsc', messages: 1 },
    rounds: [],
  };
  await measurePages(
    async () => {
      throw new Error('base server failed to start: next start exited with 1');
    },
    [result],
    { httpPairs: 1, httpWarmup: 1, nodeSamples: 1 },
    true
  );
  expect(result.error).toBe(
    'not comparable: base server failed to start: next start exited with 1'
  );
});

it('rejects a missing app instead of crashing on the spawn error', async () => {
  await expect(
    startServer(
      {
        ref: { name: 'base', tarballs: {} },
        dir: '/nonexistent/gt-runtime-bench/app',
        nodePrograms: {},
      } as unknown as BuiltApp,
      undefined
    )
  ).rejects.toThrow('base app missing; rerun without --skip-build');
});

it('gives up on a readiness probe that stalls mid-body at the deadline', async () => {
  const http = createServer((_, response) => {
    response.writeHead(200);
    response.write('tok');
  });
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  try {
    await expect(
      waitUntilReady(origin, () => true, 'token', 300)
    ).resolves.toBe(false);
  } finally {
    http.closeAllConnections();
    http.close();
  }
});
