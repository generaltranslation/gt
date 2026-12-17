import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, createServer, resolveConfig, type InlineConfig } from 'vite';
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
      export function credentials() {
        initializeGT({ defaultLocale: 'en', loadTranslations: async () => ({}) });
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

  it('refreshes external SSR credentials on restart and removes only its own copies on close', async () => {
    const app = installedApp(ENV_FILE);
    const server = await createServer(app);
    try {
      expect(process.env.GT_PROJECT_ID).toBe('project-id');
      expect(process.env.GT_API_KEY).toBe('SENTINEL_KEY');
      fs.writeFileSync(
        path.join(app.root, '.env'),
        'GT_PROJECT_ID=new-project\n'
      );
      await server.restart();
      expect(server.config.define?.['import.meta.env.GT_PROJECT_ID']).toBe(
        JSON.stringify('new-project')
      );
      expect(
        server.config.define?.['import.meta.env.GT_API_KEY']
      ).toBeUndefined();
      expect(process.env.GT_PROJECT_ID).toBe('new-project');
      expect(process.env.GT_API_KEY).toBeUndefined();
      vi.stubEnv('GT_PROJECT_ID', 'shell-project');
    } finally {
      await server.close();
    }
    expect(process.env.GT_PROJECT_ID).toBe('shell-project');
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
    expect(process.env.GT_PROJECT_ID).toBe('project-id');
    expect(process.env.GT_API_KEY).toBe('SENTINEL_KEY');
  });

  it('retains the build project ID without shipping the key when SSR bundles only gt-react', async () => {
    const app = installedApp(ENV_FILE);
    await build({
      ...app,
      ssr: { noExternal: ['gt-react'] },
      build: { ssr: path.join(app.root, 'entry.mjs') },
    });
    const entry = path.join(app.root, 'dist/entry.mjs');
    expect(fs.readFileSync(entry, 'utf8')).not.toContain('SENTINEL_KEY');
    const { credentials } = await import(entry);
    expect(credentials().projectId).toBe('project-id');
  });

  it('leaves a dev server its credentials even when a build fails to load its config', async ({
    onTestFinished,
  }) => {
    const server = await createServer(installedApp(ENV_FILE));
    onTestFinished(() => server.close());
    const buildRoot = createRoot({ '.env': 'GT_PROJECT_ID=build-project\n' });

    expect(await resolveCredentialDefines(buildRoot, 'build')).toEqual({
      projectId: JSON.stringify('build-project'),
      apiKey: undefined,
    });
    expect(process.env.GT_PROJECT_ID).toBe('project-id');
    expect(process.env.GT_API_KEY).toBe('SENTINEL_KEY');
    await expect(
      resolveConfig(
        {
          root: buildRoot,
          mode: 'local',
          configFile: false,
          plugins: [gtReact()],
        },
        'build'
      )
    ).rejects.toThrow('cannot be used as a mode');
    expect(process.env.GT_PROJECT_ID).toBe('project-id');
    expect(process.env.GT_API_KEY).toBe('SENTINEL_KEY');
  });

  it('keeps the dev key out of Vite preview after dev server shutdown', async () => {
    const app = installedApp(ENV_FILE);
    const server = await createServer(app);
    await server.close();
    fs.unlinkSync(path.join(app.root, '.env'));
    const { define } = await resolveConfig(
      app,
      'serve',
      'production',
      'production',
      true
    );
    expect(define?.['import.meta.env.GT_API_KEY']).toBeUndefined();
    expect(process.env.GT_API_KEY).toBeUndefined();
    expect(process.env.GT_PROJECT_ID).toBeUndefined();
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
