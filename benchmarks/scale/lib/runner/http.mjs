import { Agent, request as httpRequest } from 'node:http';
import { createServer } from 'node:net';

export const NO_CACHE_HEADERS = {
  'cache-control': 'no-cache, no-store',
  pragma: 'no-cache',
};

export function createAgent() {
  return new Agent({ keepAlive: true, maxSockets: 1 });
}

export function request(
  url,
  { agent, headers = {}, timeoutMs = 60000, retried = false } = {}
) {
  return new Promise((resolve, reject) => {
    const start = process.hrtime.bigint();
    const req = httpRequest(
      url,
      { method: 'GET', agent, headers: { ...NO_CACHE_HEADERS, ...headers } },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const ms = Number(process.hrtime.bigint() - start) / 1e6;
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks),
            ms,
          });
        });
        res.on('error', reject);
      }
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Timed out after ${timeoutMs} ms: ${url}`));
    });
    req.on('error', (error) => {
      // A server may close an idle keep-alive socket just as the agent reuses it.
      if (req.reusedSocket && error.code === 'ECONNRESET' && !retried) {
        resolve(request(url, { agent, headers, timeoutMs, retried: true }));
      } else {
        reject(error);
      }
    });
    req.end();
  });
}

const MAX_REDIRECTS = 5;

export async function followRedirect(origin, path, options) {
  let current = path;
  let response = await request(`${origin}${current}`, options);
  for (let hop = 0; hop < MAX_REDIRECTS; hop += 1) {
    const location = response.headers.location;
    if (response.status < 300 || response.status >= 400 || !location) break;
    const target = new URL(location, `${origin}${current}`);
    if (target.origin !== origin) break;
    current = `${target.pathname}${target.search}`;
    response = await request(`${origin}${current}`, options);
  }
  return { path: current, response };
}

export function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}
