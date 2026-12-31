import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { build, createServer, resolveConfig } from 'vite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getI18nConfig } from 'gt-i18n/internal';
import { defaultLocaleCookieName } from '@generaltranslation/web/cookies';
import { gtSvelte } from '../src/vite';

describe('gtSvelte', () => {
  let envDir: string;

  beforeEach(() => {
    // loadEnv also reads GT_ variables from the shell running the tests.
    vi.stubEnv('GT_PROJECT_ID', undefined);
    vi.stubEnv('GT_API_KEY', undefined);
    envDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-svelte-vite-'));
    fs.writeFileSync(
      path.join(envDir, '.env'),
      'GT_PROJECT_ID=project-id\nGT_API_KEY=SENTINEL_KEY\n'
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(envDir, { recursive: true, force: true });
  });

  it('names gt-svelte and gtSvelte() in its diagnostics', async () => {
    await expect(
      resolveConfig(
        {
          root: envDir,
          envPrefix: 'GT_',
          configFile: false,
          plugins: [gtSvelte()],
        },
        'build'
      )
    ).rejects.toThrow(/^gt-svelte Error: .*gtSvelte\(\) already passes/s);
  });

  it('keeps the build project ID but not the key when SSR bundles only gt-svelte', async () => {
    const modules = path.join(envDir, 'node_modules');
    fs.mkdirSync(modules);
    fs.symlinkSync(process.cwd(), path.join(modules, 'gt-svelte'), 'junction');
    for (const dep of [
      'gt-i18n',
      'svelte',
      'generaltranslation',
      '@generaltranslation',
    ]) {
      fs.symlinkSync(
        path.resolve('node_modules', dep),
        path.join(modules, dep),
        'junction'
      );
    }
    const entry = path.join(envDir, 'entry.mjs');
    fs.writeFileSync(entry, `export { initializeGT } from 'gt-svelte';`);
    await build({
      root: envDir,
      configFile: false,
      logLevel: 'silent',
      plugins: [svelte(), gtSvelte()],
      // Vite otherwise treats workspace links differently from installed packages.
      resolve: { preserveSymlinks: true },
      ssr: { noExternal: ['gt-svelte'], external: ['svelte'] },
      build: { ssr: entry },
    });

    const output = path.join(envDir, 'dist/entry.mjs');
    expect(fs.readFileSync(output, 'utf8')).not.toContain('SENTINEL_KEY');
    expect(process.env.GT_PROJECT_ID).toBeUndefined();
    expect(process.env.GT_API_KEY).toBeUndefined();
    const { initializeGT } = await import(output);
    initializeGT({ defaultLocale: 'en' });
    expect(getI18nConfig().getProjectId()).toBe('project-id');
  });

  it('injects dev credentials and shares locale cookie settings across SSR modules', async () => {
    const server = await createServer({
      root: process.cwd(),
      envDir,
      configFile: false,
      logLevel: 'silent',
      plugins: [gtSvelte()],
      server: { middlewareMode: true, ws: false },
      appType: 'custom',
      optimizeDeps: { noDiscovery: true, include: [] },
    });
    try {
      const { initializeGT } = await server.ssrLoadModule(
        '/src/runtime/config.ts?a'
      );
      const { parseLocale } = await server.ssrLoadModule(
        '/src/runtime/config.ts?b'
      );
      const config = { defaultLocale: 'en', locales: ['fr', 'de'] };
      const request = {
        headers: new Headers({
          cookie: `language=fr; ${defaultLocaleCookieName}=de`,
        }),
      };

      initializeGT({ ...config, localeCookieName: 'language' });
      expect(getI18nConfig().getProjectId()).toBe('project-id');
      expect(getI18nConfig().getRuntimeConfig().apiKey).toBe('SENTINEL_KEY');
      expect(parseLocale(request)).toBe('fr');
      initializeGT(config);
      expect(parseLocale(request)).toBe('de');
    } finally {
      await server.close();
    }
  });
});
