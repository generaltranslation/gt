import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, it } from 'vitest';
import {
  checkPage,
  logsGTDiagnostic,
  startAll,
  type Server,
} from '../measure.ts';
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

it('fails a page whose first render, made by the readiness probe, logged a GT diagnostic', async () => {
  const http = createServer((_, response) =>
    response.end(`<p>${translationMarker}Hello</p>`)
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
