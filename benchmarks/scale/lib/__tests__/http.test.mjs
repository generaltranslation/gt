import { createServer } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAgent, followRedirect, request } from '../runner/http.mjs';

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
  expect(second.status).toBe(200);
});

describe('followRedirect', () => {
  let redirects;
  let redirectsOrigin;

  beforeAll(async () => {
    const locations = {
      '/a': '/b/',
      '/b/': 'c',
      '/away': 'http://example.invalid/x',
      '/loop': '/loop',
    };
    redirects = createServer((req, res) => {
      const location = locations[req.url];
      res.writeHead(location ? 307 : 200, location ? { location } : {});
      res.end();
    });
    await new Promise((resolve) => redirects.listen(0, '127.0.0.1', resolve));
    redirectsOrigin = `http://127.0.0.1:${redirects.address().port}`;
  });

  afterAll(() => redirects.close());

  it.each([
    ['/plain', '/plain', 200],
    ['/a', '/b/c', 200],
    ['/away', '/away', 307],
    ['/loop', '/loop', 307],
  ])('resolves %s to %s (status %i)', async (start, path, status) => {
    const page = await followRedirect(redirectsOrigin, start, {});
    expect([page.path, page.response.status]).toEqual([path, status]);
  });
});
