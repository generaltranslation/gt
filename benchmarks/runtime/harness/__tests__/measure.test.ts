import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, it } from 'vitest';
import {
  checkPage,
  logsGTDiagnostic,
  measurePage,
  startAll,
  waitUntilReady,
  type Server,
} from '../measure.ts';
import type { HttpMeasure } from '../types.ts';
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
      .end(`<p>${translationMarker}Hello</p>`);
  });
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  try {
    await waitUntilReady(origin, () => true);
    expect(stderr).toEqual([]);
  } finally {
    http.close();
  }
});
