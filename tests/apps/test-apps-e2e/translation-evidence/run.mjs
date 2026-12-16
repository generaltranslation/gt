import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, dirname, relative, resolve } from 'node:path';

const modules = resolve(
  import.meta.dirname,
  '../../next-app-router/node_modules'
);
const cwd = mkdtempSync(join(import.meta.dirname, 'build-'));
try {
  cpSync(join(import.meta.dirname, 'fixture'), cwd, { recursive: true });
  mkdirSync(join(cwd, 'node_modules'));
  let root = cwd;
  for (const pkg of ['gt-next', 'next', 'react', 'react-dom']) {
    const path = realpathSync(join(modules, pkg));
    while (relative(root, path).startsWith('..')) root = dirname(root);
    symlinkSync(path, join(cwd, 'node_modules', pkg), 'dir');
  }
  const { version } = JSON.parse(
    readFileSync(join(modules, 'next/package.json'), 'utf8')
  );
  writeFileSync(
    join(cwd, 'package.json'),
    JSON.stringify({ private: true, dependencies: { next: version } })
  );
  function build(stdio, fromParent = false) {
    execFileSync(
      process.execPath,
      [
        join(modules, 'next/dist/bin/next'),
        'build',
        ...(fromParent ? [cwd] : []),
        '--turbopack',
      ],
      {
        cwd: fromParent ? dirname(cwd) : cwd,
        stdio,
        env: {
          ...process.env,
          NEXT_TELEMETRY_DISABLED: '1',
          FIXTURE_ROOT: root,
        },
      }
    );
  }
  build('inherit');
  const { client, server, fallback } = JSON.parse(
    readFileSync(join(cwd, 'report.json'), 'utf8')
  );
  const hashes = (chunks) =>
    new Set(
      Object.values(chunks)
        .flat()
        .map((reader) => reader.hash)
    );
  const shared = '11719c5904be9c9a',
    unused = '2f3d207654fb30fb',
    title = '860d76c937aa9b15';
  const deferred = 'cbd812d2eb50ab00',
    jsx = '7b128caa8c479436';
  const variants = ['2b433bcc9e72f75a', '67490eab878cbc92'];
  const expected = [shared, deferred, jsx, ...variants];
  assert.deepEqual(hashes(client), new Set(expected));
  assert.deepEqual(hashes(server), new Set([...expected, title]));
  assert.deepEqual(fallback, [
    { kind: 'unknown', hash: unused },
    { kind: 'deferred', hash: deferred },
  ]);
  for (const file of [...Object.keys(client), ...Object.keys(server)]) {
    const chunk = readFileSync(join(cwd, '.next', file), 'utf8');
    assert.match(chunk, /globalThis\.GTE1_[a-f0-9]{16}/);
    assert.doesNotMatch(chunk, /Unused label/);
  }
  rmSync(join(cwd, 'report.json'));
  build('inherit', true);
  const parentReport = JSON.parse(
    readFileSync(join(cwd, 'report.json'), 'utf8')
  );
  assert.deepEqual(hashes(parentReport.client), hashes(client));
  assert.deepEqual(hashes(parentReport.server), hashes(server));
  assert.deepEqual(parentReport.fallback, fallback);
  const card = join(cwd, 'src/app/Card.jsx');
  writeFileSync(card, readFileSync(card, 'utf8') + '\n');
  assert.throws(() => build('pipe'), /Stale translation source digest/);
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
