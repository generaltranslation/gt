import { expect, it } from 'vitest';
import { logsGTDiagnostic, startAll } from '../measure.ts';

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
