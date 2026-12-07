import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { pinPackedClosure, setGTConfigOptions } from '../runner/app.mjs';

it('writes withGTConfig() options without expanding $ patterns', () => {
  const appDir = mkdtempSync(join(tmpdir(), 'scale-app-'));
  writeFileSync(join(appDir, 'next.config.ts'), 'withGTConfig(nextConfig)');
  setGTConfigOptions(appDir, { description: '$&' });
  expect(readFileSync(join(appDir, 'next.config.ts'), 'utf8')).toContain(
    '"description": "$&"'
  );
});

it('pins the same tarball paths whatever directory the tarballs come from', () => {
  const pinned = ['cfc18b7a7590', '3d9775853d89'].map((sha) => {
    const tarballs = join(mkdtempSync(join(tmpdir(), 'scale-tarballs-')), sha);
    mkdirSync(tarballs);
    writeFileSync(join(tarballs, 'gt-next-1.0.0.tgz'), 'tarball');
    const appDir = mkdtempSync(join(tmpdir(), 'scale-app-'));
    writeFileSync(join(appDir, 'package.json'), '{}');
    pinPackedClosure(appDir, [
      { name: 'gt-next', tarball: join(tarballs, 'gt-next-1.0.0.tgz') },
    ]);
    return readFileSync(join(appDir, 'package.json'), 'utf8');
  });
  expect(pinned[0]).toBe(pinned[1]);
});
