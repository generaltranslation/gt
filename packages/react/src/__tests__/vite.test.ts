import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  build,
  createServer,
  preview,
  resolveConfig,
  type InlineConfig,
} from 'vite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gtReact } from '../vite';

const tempDirs: string[] = [];

function createRoot(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-react-vite-'));
  tempDirs.push(root);
  for (const [file, contents] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), contents);
  }
  return root;
}

async function resolveCredentialDefines(
  root: string,
  command: 'serve' | 'build',
  envDir?: string
) {
  const { define = {} } = await resolveConfig(
    {
      root,
      envDir,
      configFile: false,
      logLevel: 'silent',
      plugins: [gtReact()],
    },
    command
  );
  return {
    projectId: define['import.meta.env.GT_PROJECT_ID'],
    apiKey: define['import.meta.env.GT_API_KEY'],
  };
}

const ENV_FILE = 'GT_PROJECT_ID=project-id\nGT_API_KEY=SENTINEL_KEY\n';

function installedApp(env: string) {
  const root = createRoot({
    '.env': env,
    'entry.mjs': `
      import { initializeGT } from 'gt-react';
      import { getI18nConfig } from 'gt-i18n/internal';
      export function credentials(config) {
        initializeGT({ defaultLocale: 'en', loadTranslations: async () => ({}), ...config });
        return getI18nConfig().getRuntimeConfig();
      }
    `,
  });
  const packageRoot = fileURLToPath(new URL('../..', import.meta.url));
  const modules = path.join(root, 'node_modules');
  fs.mkdirSync(modules);
  fs.symlinkSync(packageRoot, path.join(modules, 'gt-react'), 'junction');
  for (const dep of ['gt-i18n', 'react', '@generaltranslation']) {
    fs.symlinkSync(
      path.join(packageRoot, 'node_modules', dep),
      path.join(modules, dep),
      'junction'
    );
  }
  return {
    root,
    // Vite otherwise treats workspace links differently from installed packages.
    resolve: { preserveSymlinks: true },
    configFile: false,
    logLevel: 'silent',
    plugins: [gtReact()],
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  } satisfies InlineConfig;
}

describe('gtReact', () => {
  beforeEach(() => {
    // loadEnv also reads GT_ variables from the shell running the tests.
    vi.stubEnv('GT_PROJECT_ID', undefined);
    vi.stubEnv('GT_API_KEY', undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exposes the project ID and API key to the dev server', async () => {
    const root = createRoot({ '.env': ENV_FILE });

    expect(await resolveCredentialDefines(root, 'serve')).toEqual({
      projectId: JSON.stringify('project-id'),
      apiKey: JSON.stringify('SENTINEL_KEY'),
    });
    expect(process.env.GT_PROJECT_ID).toBeUndefined();
    expect(process.env.GT_API_KEY).toBeUndefined();
  });

  it('reloads transformed SSR credentials on restart without changing process.env', async () => {
    const app = installedApp(ENV_FILE);
    const server = await createServer(app);
    try {
      const before = await server.ssrLoadModule('/entry.mjs');
      expect(before.credentials()).toMatchObject({
        projectId: 'project-id',
        apiKey: 'SENTINEL_KEY',
      });
      expect(process.env.GT_PROJECT_ID).toBeUndefined();
      expect(process.env.GT_API_KEY).toBeUndefined();
      fs.writeFileSync(
        path.join(app.root, '.env'),
        'GT_PROJECT_ID=new-project\n'
      );
      await server.restart();
      const after = await server.ssrLoadModule('/entry.mjs');
      expect(after.credentials()).toMatchObject({
        projectId: 'new-project',
        apiKey: undefined,
      });
      expect(process.env.GT_PROJECT_ID).toBeUndefined();
      expect(process.env.GT_API_KEY).toBeUndefined();
    } finally {
      await server.close();
    }
    expect(process.env.GT_PROJECT_ID).toBeUndefined();
    expect(process.env.GT_API_KEY).toBeUndefined();
  });

  it('isolates SSR credentials across live roots', async ({
    onTestFinished,
  }) => {
    const plugins = [gtReact()];
    const [first, second] = await Promise.all([
      createServer({ ...installedApp(ENV_FILE), plugins }),
      createServer({ ...installedApp('GT_PROJECT_ID=other\n'), plugins }),
    ]);
    onTestFinished(() => first.close());
    onTestFinished(() => second.close());
    expect(process.env.GT_PROJECT_ID).toBeUndefined();
    expect(process.env.GT_API_KEY).toBeUndefined();
    const a = await first.ssrLoadModule('/entry.mjs');
    const b = await second.ssrLoadModule('/entry.mjs');
    expect(a.credentials()).toMatchObject({
      projectId: 'project-id',
      apiKey: 'SENTINEL_KEY',
    });
    expect(b.credentials()).toMatchObject({
      projectId: 'other',
      apiKey: undefined,
    });
    await second.close();
    expect(process.env.GT_PROJECT_ID).toBeUndefined();
    expect(process.env.GT_API_KEY).toBeUndefined();
  });

  it('uses only config or shell credentials outside the dev server transforms', async () => {
    const app = installedApp(ENV_FILE);
    const server = await createServer(app);
    try {
      const { credentials } = await import(path.join(app.root, 'entry.mjs'));
      expect(credentials({ projectId: 'other' })).toMatchObject({
        projectId: 'other',
        apiKey: undefined,
      });
      vi.stubEnv('GT_PROJECT_ID', 'shell-project');
      vi.stubEnv('GT_API_KEY', 'shell-key');
      expect(credentials()).toMatchObject({
        projectId: 'shell-project',
        apiKey: 'shell-key',
      });
      const explicit = { projectId: 'other', apiKey: 'explicit-key' };
      expect(credentials(explicit)).toMatchObject(explicit);
    } finally {
      await server.close();
    }
    expect(process.env.GT_PROJECT_ID).toBe('shell-project');
    expect(process.env.GT_API_KEY).toBe('shell-key');
  });

  it('keeps the build project ID without inheriting a live dev key during preview', async ({
    onTestFinished,
  }) => {
    const server = await createServer(installedApp(ENV_FILE));
    onTestFinished(() => server.close());
    const app = installedApp('GT_PROJECT_ID=other\nGT_API_KEY=BUILD_KEY\n');
    await build({
      ...app,
      ssr: { noExternal: ['gt-react'] },
      build: { ssr: path.join(app.root, 'entry.mjs') },
    });
    const entry = path.join(app.root, 'dist/entry.mjs');
    expect(fs.readFileSync(entry, 'utf8')).not.toMatch(
      /SENTINEL_KEY|BUILD_KEY/
    );

    const production = await preview({
      ...app,
      preview: { host: '127.0.0.1', port: 0 },
    });
    onTestFinished(() => production.close());
    expect(
      production.config.define?.['import.meta.env.GT_API_KEY']
    ).toBeUndefined();
    const { credentials } = await import(entry);
    expect(credentials()).toMatchObject({
      projectId: 'other',
      apiKey: undefined,
    });
    expect(process.env.GT_PROJECT_ID).toBeUndefined();
    expect(process.env.GT_API_KEY).toBeUndefined();
  });

  it('leaves process.env alone for a build', async () => {
    const root = createRoot({ '.env': ENV_FILE });

    await resolveCredentialDefines(root, 'build');

    expect(process.env.GT_PROJECT_ID).toBeUndefined();
    expect(process.env.GT_API_KEY).toBeUndefined();
  });

  it('exposes only the project ID to a build', async () => {
    const root = createRoot({ '.env': ENV_FILE });

    expect(await resolveCredentialDefines(root, 'build')).toEqual({
      projectId: JSON.stringify('project-id'),
      apiKey: undefined,
    });
  });

  it('exposes nothing when the variables are unset or empty', async () => {
    const root = createRoot({ '.env': 'GT_PROJECT_ID=\n' });

    expect(await resolveCredentialDefines(root, 'serve')).toEqual({
      projectId: undefined,
      apiKey: undefined,
    });
  });

  it('reads the environment and the envDir Vite uses', async () => {
    vi.stubEnv('GT_API_KEY', 'shell-key');
    const root = createRoot({ 'env/.env': 'GT_PROJECT_ID=env-dir-project\n' });

    expect(await resolveCredentialDefines(root, 'serve', 'env')).toEqual({
      projectId: JSON.stringify('env-dir-project'),
      apiKey: JSON.stringify('shell-key'),
    });
  });

  it('reads only the environment when env files are off', async () => {
    vi.stubEnv('GT_PROJECT_ID', 'shell-project');
    const root = createRoot({ '.env': ENV_FILE });

    const { define = {} } = await resolveConfig(
      { root, envFile: false, configFile: false, plugins: [gtReact()] },
      'serve'
    );
    expect(define['import.meta.env.GT_PROJECT_ID']).toBe(
      JSON.stringify('shell-project')
    );
    expect(define['import.meta.env.GT_API_KEY']).toBeUndefined();
  });

  it('rejects an envPrefix that makes Vite inline GT_API_KEY', async () => {
    await expect(
      resolveConfig(
        {
          root: createRoot({}),
          envPrefix: ['VITE_', 'GT_'],
          configFile: false,
          plugins: [gtReact()],
        },
        'build'
      )
    ).rejects.toThrow("Vite's envPrefix matches GT_API_KEY");
  });
});
