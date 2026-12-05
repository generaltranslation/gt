import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { setGTConfigOptions } from '../runner/app.mjs';

it('writes withGTConfig() options without expanding $ patterns', () => {
  const appDir = mkdtempSync(join(tmpdir(), 'scale-app-'));
  writeFileSync(join(appDir, 'next.config.ts'), 'withGTConfig(nextConfig)');
  setGTConfigOptions(appDir, { description: '$&' });
  expect(readFileSync(join(appDir, 'next.config.ts'), 'utf8')).toContain(
    '"description": "$&"'
  );
});
