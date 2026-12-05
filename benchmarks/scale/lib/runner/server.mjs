import { connect } from 'node:net';
import { nextBin } from './app.mjs';
import { spawnTracked } from './proc.mjs';

function canConnect(port) {
  return new Promise((resolve) => {
    const socket = connect({ port, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

export async function startServer({ appDir, port, logFile }) {
  const handle = spawnTracked(
    process.execPath,
    [nextBin(appDir), 'start', '-p', String(port), '-H', '127.0.0.1'],
    {
      cwd: appDir,
      env: { NEXT_TELEMETRY_DISABLED: '1', NODE_ENV: 'production' },
      logFile,
    }
  );
  let exited = false;
  void handle.exited.then(() => {
    exited = true;
  });
  const start = performance.now();
  while (performance.now() - start < 120000) {
    if (exited) {
      throw new Error(`next start exited early in ${appDir}. Log: ${logFile}`);
    }
    if (await canConnect(port)) {
      return {
        pid: handle.pid,
        origin: `http://127.0.0.1:${port}`,
        readyMs: performance.now() - start,
        stop: handle.stop,
      };
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await handle.stop();
  throw new Error(
    `next start did not become ready in ${appDir}. Log: ${logFile}`
  );
}
