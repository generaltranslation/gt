import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, resolveConfig } from 'vite';
import { getI18nConfig } from 'gt-i18n/internal';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gtVue } from '../vite';

async function resolveCredentialDefines(command: 'serve' | 'build') {
  const { define = {} } = await resolveConfig(
    { configFile: false, envFile: false, plugins: [gtVue()] },
    command
  );
  return {
    projectId: define['import.meta.env.GT_PROJECT_ID'],
    apiKey: define['import.meta.env.GT_API_KEY'],
  };
}

describe('gtVue', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('exposes the API key to the dev server only', async () => {
    vi.stubEnv('GT_PROJECT_ID', 'project-id');
    vi.stubEnv('GT_API_KEY', 'SENTINEL_KEY');

    expect(gtVue().name).toBe('gt-vue');
    expect(await resolveCredentialDefines('serve')).toEqual({
      projectId: JSON.stringify('project-id'),
      apiKey: JSON.stringify('SENTINEL_KEY'),
    });
    expect(await resolveCredentialDefines('build')).toEqual({
      projectId: JSON.stringify('project-id'),
      apiKey: undefined,
    });
  });

  it('keeps the build project ID but not the key when SSR bundles only gt-vue', async ({
    onTestFinished,
  }) => {
    vi.stubEnv('GT_PROJECT_ID', undefined);
    vi.stubEnv('GT_API_KEY', undefined);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-vue-vite-'));
    onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.writeFileSync(
      path.join(root, '.env'),
      'GT_PROJECT_ID=project-id\nGT_API_KEY=SENTINEL_KEY\n'
    );
    const modules = path.join(root, 'node_modules');
    fs.mkdirSync(modules);
    fs.symlinkSync(process.cwd(), path.join(modules, 'gt-vue'), 'junction');
    for (const dep of [
      'gt-i18n',
      'vue',
      'generaltranslation',
      '@generaltranslation',
    ]) {
      fs.symlinkSync(
        path.resolve('node_modules', dep),
        path.join(modules, dep),
        'junction'
      );
    }
    const entry = path.join(root, 'entry.mjs');
    fs.writeFileSync(entry, `export { initializeGT } from 'gt-vue';`);
    await build({
      root,
      configFile: false,
      logLevel: 'silent',
      plugins: [gtVue()],
      // Vite otherwise treats workspace links differently from installed packages.
      resolve: { preserveSymlinks: true },
      ssr: { noExternal: ['gt-vue'] },
      build: { ssr: entry },
    });

    const output = path.join(root, 'dist/entry.mjs');
    expect(fs.readFileSync(output, 'utf8')).not.toContain('SENTINEL_KEY');
    expect(process.env.GT_PROJECT_ID).toBeUndefined();
    expect(process.env.GT_API_KEY).toBeUndefined();
    const { initializeGT } = await import(output);
    initializeGT({ defaultLocale: 'en' });
    expect(getI18nConfig().getProjectId()).toBe('project-id');
  });

  it('names gt-vue when envPrefix would inline GT_API_KEY', async () => {
    await expect(
      resolveConfig(
        { configFile: false, envPrefix: ['GT_'], plugins: [gtVue()] },
        'build'
      )
    ).rejects.toThrow('gtVue()');
  });
});
