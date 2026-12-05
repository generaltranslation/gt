import { createServer } from 'node:http';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createAgent, request } from '../runner/http.mjs';

let server;
let origin;

beforeAll(async () => {
  const served = new WeakMap();
  server = createServer((req, res) => {
    const count = (served.get(req.socket) ?? 0) + 1;
    served.set(req.socket, count);
    if (count > 1) {
      req.socket.destroy();
      return;
    }
    res.end('ok');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => server.close());

it('retries a request whose reused keep-alive socket the server closed', async () => {
  const agent = createAgent();
  await request(`${origin}/`, { agent });
  const second = await request(`${origin}/`, { agent });
  agent.destroy();
  expect([second.status, second.body.toString()]).toEqual([200, 'ok']);
});
