import { expect, it } from 'vitest';
import { startAll } from '../measure.ts';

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
