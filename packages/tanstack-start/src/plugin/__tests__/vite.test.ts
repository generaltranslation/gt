import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, createServer } from 'vite';
import type { Plugin, ResolvedConfig } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gtTanstackStart } from '../vite';
import type { GTTanstackStartPluginOptions } from '../vite';

const COMPILER_PLUGIN_NAME = '@generaltranslation/GT_PLUGIN';

const T_FIXTURE = `
  import { jsx } from 'react/jsx-runtime';
  import { T } from 'gt-tanstack-start';
  export const el = jsx(T, { children: "Hello world" });
`;

const tempDirs: string[] = [];

const BABEL: Omit<GTTanstackStartPluginOptions, 'config'> = {
  experimentalCompilerOptions: { type: 'babel' },
};

function createPlugins(
  options: Omit<GTTanstackStartPluginOptions, 'config'> = {},
  configContents: Record<string, unknown> = {}
): { plugins: Plugin[]; root: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-tanstack-start-'));
  tempDirs.push(root);
  const config = path.join(root, 'gt.config.json');
  fs.writeFileSync(
    config,
    JSON.stringify({ defaultLocale: 'en', locales: ['fr'], ...configContents })
  );
  return { plugins: gtTanstackStart({ ...options, config }), root };
}

function findPlugin(plugins: Plugin[], name: string): Plugin | undefined {
  return plugins.find((plugin) => plugin.name === name);
}

async function runTransform(
  plugin: Plugin,
  code: string,
  id: string,
  transformOptions?: { ssr?: boolean }
): Promise<string | null> {
  const transform = plugin.transform;
  if (!transform) throw new Error('Expected a transform hook');
  const handler =
    typeof transform === 'function' ? transform : transform.handler;
  const result = await handler.call(
    {} as ThisParameterType<typeof handler>,
    code,
    id,
    transformOptions
  );
  if (!result) return null;
  return typeof result === 'string' ? result : (result.code ?? null);
}

function resolveConfig(
  configPlugin: Plugin,
  root: string,
  plugins: Plugin[],
  command: ResolvedConfig['command'] = 'serve'
): ReturnType<typeof vi.fn> {
  const warnOnce = vi.fn();
  const configResolved = configPlugin.configResolved;
  if (typeof configResolved !== 'function') {
    throw new Error('Expected a configResolved hook');
  }
  configResolved.call(
    {} as ThisParameterType<typeof configResolved>,
    {
      root,
      plugins,
      command,
      logger: { warnOnce },
    } as unknown as ResolvedConfig
  );
  return warnOnce;
}

describe('gtTanstackStart', () => {
  afterEach(() => {
    for (const tempDir of tempDirs.splice(0)) {
      fs.rmSync(tempDir, { force: true, recursive: true });
    }
  });

  it('omits the GT compiler plugin by default', () => {
    const { plugins } = createPlugins();

    expect(plugins.map((plugin) => plugin.name)).toEqual([
      'gt-tanstack-start',
      'gt-react',
    ]);
  });

  it("includes the GT compiler plugin when type is 'babel'", () => {
    const { plugins } = createPlugins(BABEL);

    expect(plugins.map((plugin) => plugin.name)).toEqual([
      'gt-tanstack-start',
      'gt-react',
      COMPILER_PLUGIN_NAME,
    ]);
  });

  it('warns when gt.config.json enables auto JSX injection without the compiler', () => {
    const { plugins, root } = createPlugins(
      {},
      { files: { gt: { parsingFlags: { enableAutoJsxInjection: true } } } }
    );

    const warnOnce = resolveConfig(plugins[0], root, plugins);
    expect(warnOnce).toHaveBeenCalledWith(
      expect.stringContaining(
        'Automatic JSX injection requires the GT compiler'
      )
    );
  });

  it("omits the GT compiler plugin when type is 'none'", () => {
    const { plugins } = createPlugins({
      experimentalCompilerOptions: { type: 'none' },
    });

    expect(plugins.map((plugin) => plugin.name)).toEqual([
      'gt-tanstack-start',
      'gt-react',
    ]);
  });

  it('keeps the GT compiler plugin without hashes when compileTimeHash is false', async () => {
    const { plugins, root } = createPlugins({
      experimentalCompilerOptions: { type: 'babel', compileTimeHash: false },
    });
    const compiler = findPlugin(plugins, COMPILER_PLUGIN_NAME)!;

    expect(plugins.map((plugin) => plugin.name)).toEqual([
      'gt-tanstack-start',
      'gt-react',
      COMPILER_PLUGIN_NAME,
    ]);
    expect(resolveConfig(plugins[0], root, plugins)).not.toHaveBeenCalled();
    const output = await runTransform(
      compiler,
      T_FIXTURE,
      path.join(root, 'src/routes/index.tsx')
    );
    expect(output ?? '').not.toContain('_hash');
  });

  it('injects _hash into <T> imported from gt-tanstack-start', async () => {
    const { plugins, root } = createPlugins(BABEL);
    const compiler = findPlugin(plugins, COMPILER_PLUGIN_NAME)!;

    const output = await runTransform(
      compiler,
      T_FIXTURE,
      path.join(root, 'src/routes/index.tsx')
    );

    expect(output).toContain('_hash: "');
  });

  it.each(['tsr-split=component', 'tsr-shared=1'])(
    'injects _hash into TanStack Router code-split route modules (?%s)',
    async (query) => {
      const { plugins, root } = createPlugins(BABEL);
      const compiler = findPlugin(plugins, COMPILER_PLUGIN_NAME)!;

      const output = await runTransform(
        compiler,
        T_FIXTURE,
        `${path.join(root, 'src/routes/index.tsx')}?${query}`
      );

      expect(output).toContain('_hash: "');
    }
  );

  it('skips other query modules', async () => {
    const { plugins, root } = createPlugins(BABEL);
    const compiler = findPlugin(plugins, COMPILER_PLUGIN_NAME)!;

    const output = await runTransform(
      compiler,
      T_FIXTURE,
      `${path.join(root, 'src/routes/index.tsx')}?raw`
    );

    expect(output).toBeNull();
  });

  it('skips modules in node_modules', async () => {
    const { plugins, root } = createPlugins(BABEL);
    const compiler = findPlugin(plugins, COMPILER_PLUGIN_NAME)!;

    const output = await runTransform(
      compiler,
      T_FIXTURE,
      path.join(root, 'node_modules/some-dependency/index.js')
    );

    expect(output).toBeNull();
    expect(compiler.transform).toMatchObject({
      filter: { id: { exclude: expect.any(RegExp) } },
    });
  });

  it('keeps the compiler ahead of the other transforms, so it reads a file before React Compiler does', () => {
    const { plugins } = createPlugins(BABEL);
    const compiler = findPlugin(plugins, COMPILER_PLUGIN_NAME)!;

    expect(compiler.transform).toMatchObject({ order: 'pre' });
  });

  it('warns when the GT compiler plugin is registered more than once', () => {
    const { plugins, root } = createPlugins(BABEL);
    const compiler = findPlugin(plugins, COMPILER_PLUGIN_NAME)!;

    const warnOnce = resolveConfig(plugins[0], root, [
      ...plugins,
      { name: COMPILER_PLUGIN_NAME },
    ]);
    expect(warnOnce).toHaveBeenCalledWith(
      expect.stringContaining(
        'The GT compiler plugin is registered more than once'
      )
    );

    const singleWarnOnce = resolveConfig(plugins[0], root, [
      plugins[0],
      compiler,
    ]);
    expect(singleWarnOnce).not.toHaveBeenCalled();
  });

  describe('delivery', () => {
    const OUTPUT_CONFIG = {
      locales: ['fr', 'zh'],
      files: { gt: { output: 'src/_gt/[locale].json' } },
    };

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it("passes delivery: 'splice' to the compiler, which splices client modules only", async () => {
      vi.stubEnv('NODE_ENV', 'production');
      const { plugins, root } = createPlugins(
        {
          experimentalCompilerOptions: {
            type: 'babel',
            delivery: { mode: 'splice', hashStrategy: 'locale' },
          },
        },
        OUTPUT_CONFIG
      );
      const compiler = findPlugin(plugins, COMPILER_PLUGIN_NAME)!;
      expect(compiler).toMatchObject({
        renderChunk: expect.any(Function),
        generateBundle: { order: 'post' },
        closeBundle: expect.any(Function),
      });
      const id = path.join(root, 'src/routes/index.tsx');

      expect(await runTransform(compiler, T_FIXTURE, id)).toMatch(
        /_spliced: \(\) => "@gt\/slot:[0-9a-f]{16}"/
      );
      const server = await runTransform(compiler, T_FIXTURE, id, {
        ssr: true,
      });
      expect(server).not.toContain('@gt/slot:');
      expect(server).toMatch(/_hash: "[0-9a-f]{16}"/);

      const { plugins: reloadPlugins } = createPlugins(
        {
          experimentalCompilerOptions: {
            type: 'babel',
            delivery: {
              mode: 'splice',
              hashStrategy: 'locale',
              liveSwitch: false,
            },
          },
        },
        OUTPUT_CONFIG
      );
      const reloadCompiler = findPlugin(reloadPlugins, COMPILER_PLUGIN_NAME)!;
      expect(await runTransform(reloadCompiler, T_FIXTURE, id)).toMatch(
        /_spliced: "@gt\/slot:[0-9a-f]{16}"/
      );
    });

    it.each([
      [{ mode: 'splice' } as const, true],
      [{ mode: 'splice', hashStrategy: 'chunk' } as const, false],
    ])(
      'gives delivery %j the defaults of a server-rendered app',
      (delivery, relative) => {
        const { plugins, root } = createPlugins(
          { experimentalCompilerOptions: { type: 'babel', delivery } },
          OUTPUT_CONFIG
        );
        const warnOnce = resolveConfig(plugins[0], root, plugins);
        expect(
          warnOnce.mock.calls.some(([message]) =>
            String(message).includes("hashStrategy: 'chunk' } leaves")
          )
        ).toBe(!relative);
        const config = findPlugin(plugins, COMPILER_PLUGIN_NAME)!
          .config as unknown as (
          config: object,
          env: { command: string }
        ) => { experimental?: { renderBuiltUrl?: unknown } } | undefined;

        expect(
          typeof config({}, { command: 'build' })?.experimental?.renderBuiltUrl
        ).toBe(relative ? 'function' : 'undefined');
      }
    );

    it.each([
      [
        'the plugin options',
        { localeCookieName: 'app.locale', enableI18nCookieName: 'app.i18n' },
        {},
      ],
      [
        'the splice delivery over the plugin options',
        { localeCookieName: 'other.locale', enableI18nCookieName: 'other' },
        { cookieName: 'app.locale', enableI18nCookieName: 'app.i18n' },
      ],
    ])(
      "names the runtime's cookies in the splice manifest from %s",
      async (_name, cookieNames, delivery) => {
        vi.stubEnv('NODE_ENV', 'production');
        const { plugins, root } = createPlugins(
          {
            ...cookieNames,
            experimentalCompilerOptions: {
              type: 'babel',
              delivery: { mode: 'splice', ...delivery },
            },
          },
          OUTPUT_CONFIG
        );
        fs.mkdirSync(path.join(root, 'src'));
        fs.writeFileSync(
          path.join(root, 'src/main.js'),
          'export const main = 1;\n'
        );
        // The app has no translations, which the compiler warns about
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        try {
          await build({
            root,
            configFile: false,
            logLevel: 'silent',
            build: {
              outDir: path.join(root, 'dist'),
              rollupOptions: { input: path.join(root, 'src/main.js') },
            },
            plugins: plugins.slice(2),
          });
        } finally {
          warn.mockRestore();
        }

        expect(
          JSON.parse(
            fs.readFileSync(
              path.join(root, 'dist/_gt-headers/manifest.json'),
              'utf8'
            )
          )
        ).toMatchObject({
          cookieName: 'app.locale',
          enableI18nCookieName: 'app.i18n',
        });
      }
    );

    it('accepts full liveSwitch splice delivery options and forwards them', () => {
      const configured: GTTanstackStartPluginOptions = {
        experimentalCompilerOptions: {
          type: 'babel',
          delivery: {
            mode: 'splice',
            liveSwitch: {
              callee: '__customM',
              slotsPrefix: '/_gt/slots',
              switchPath: '/_gt/switch',
              maxBatch: 50,
              slotsCacheControl: 'public, max-age=60',
            },
          },
        },
      };
      expect(configured.experimentalCompilerOptions?.delivery).toMatchObject({
        mode: 'splice',
        liveSwitch: {
          callee: '__customM',
          slotsPrefix: '/_gt/slots',
          switchPath: '/_gt/switch',
          maxBatch: 50,
          slotsCacheControl: 'public, max-age=60',
        },
      });

      const { plugins } = createPlugins(
        {
          experimentalCompilerOptions: {
            type: 'babel',
            delivery: { mode: 'splice', liveSwitch: false },
          },
        },
        OUTPUT_CONFIG
      );
      expect(findPlugin(plugins, COMPILER_PLUGIN_NAME)).toBeDefined();
    });

    it('adapts every plugin the compiler returns for a delivery that adds plugins', () => {
      const { plugins } = createPlugins(
        {
          experimentalCompilerOptions: {
            type: 'babel',
            delivery: { mode: 'split' },
          },
        },
        OUTPUT_CONFIG
      );

      expect(plugins.map((plugin) => plugin.name)).toEqual([
        'gt-tanstack-start',
        'gt-react',
        COMPILER_PLUGIN_NAME,
        `${COMPILER_PLUGIN_NAME}:chunk-translations`,
      ]);
      for (const plugin of plugins.slice(2)) {
        if (!plugin.transform) continue;
        expect(plugin.transform).toMatchObject({
          filter: { id: { exclude: expect.any(RegExp) } },
        });
      }
    });
  });
});

const CONFIG_MODULE_ID = 'gt-tanstack-start/internal/_config';
const COMPAT_CONFIG_MODULE_ID = 'gt-tanstack-start/internal/_compat-config';
const LOCALE_ROUTING_MODULE_ID = 'gt-tanstack-start/internal/localeRouting';

type ConfigModuleExports = {
  config: unknown;
  loadTranslations?: (locale: string) => Promise<unknown>;
};

type CompatConfigModuleExports = {
  dictionary?: unknown;
  loadDictionary?: (locale: string) => Promise<unknown>;
};

/**
 * Writes a temporary app and creates the plugin from its directory, as a
 * vite.config.ts run from the app root does.
 */
function createProject(
  files: Record<string, string>,
  config = 'gt.config.json',
  options: Omit<GTTanstackStartPluginOptions, 'config'> = {}
): { configPlugin: Plugin; root: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-tanstack-start-'));
  tempDirs.push(root);
  for (const [file, contents] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), contents);
  }
  const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root);
  try {
    const [configPlugin] = gtTanstackStart({
      config,
      experimentalCompilerOptions: { type: 'none' },
      ...options,
    });
    return { configPlugin, root };
  } finally {
    cwd.mockRestore();
  }
}

function gtConfig(output?: string): string {
  return JSON.stringify({
    defaultLocale: 'en',
    locales: ['en', 'fr'],
    ...(output ? { files: { gt: { output } } } : {}),
  });
}

/** Runs the plugin's resolveId and load hooks for the config module. */
async function loadConfigModuleCode(
  configPlugin: Plugin,
  root: string,
  command: ResolvedConfig['command'] = 'serve'
): Promise<{
  code: string;
  watchFiles: string[];
  warnOnce: ReturnType<typeof vi.fn>;
}> {
  const warnOnce = resolveConfig(configPlugin, root, [configPlugin], command);
  const resolveId = configPlugin.resolveId;
  const load = configPlugin.load;
  if (typeof resolveId !== 'function' || typeof load !== 'function') {
    throw new Error('Expected resolveId and load hooks');
  }
  const id = await resolveId.call(
    {} as ThisParameterType<typeof resolveId>,
    CONFIG_MODULE_ID,
    undefined,
    { isEntry: false } as Parameters<typeof resolveId>[2]
  );
  if (typeof id !== 'string') throw new Error('Expected a resolved id');
  const watchFiles: string[] = [];
  const code = await load.call(
    {
      addWatchFile: (file: string) => watchFiles.push(file),
    } as unknown as ThisParameterType<typeof load>,
    id
  );
  if (typeof code !== 'string') throw new Error('Expected module code');
  return { code, watchFiles, warnOnce };
}

const IMPORTER = '/node_modules/gt-tanstack-start/dist/index.client.mjs';

/** The module the plugin resolves the locale routing import to. */
async function resolveLocaleRouting(
  configPlugin: Plugin,
  root: string,
  command: ResolvedConfig['command'] = 'serve'
): Promise<unknown> {
  resolveConfig(configPlugin, root, [configPlugin], command);
  const resolveId = configPlugin.resolveId;
  if (typeof resolveId !== 'function') throw new Error('Expected resolveId');
  return resolveId.call(
    {
      resolve: async (id: string, importer: string | undefined) => ({
        id,
        importer,
      }),
    } as unknown as ThisParameterType<typeof resolveId>,
    LOCALE_ROUTING_MODULE_ID,
    IMPORTER,
    { isEntry: false } as Parameters<typeof resolveId>[2]
  );
}

/** The dictionary lives in its own module, imported only by compat code. */
function withCompatConfigModule(
  configPlugin: Plugin,
  root: string,
  callback: (module: CompatConfigModuleExports) => Promise<void>
): Promise<void> {
  return withConfigModule<CompatConfigModuleExports>(
    configPlugin,
    root,
    callback,
    COMPAT_CONFIG_MODULE_ID
  );
}

/** Evaluates a config module through a real Vite server. */
async function withConfigModule<Exports = ConfigModuleExports>(
  configPlugin: Plugin,
  root: string,
  callback: (module: Exports) => Promise<void>,
  moduleId: string = CONFIG_MODULE_ID
): Promise<void> {
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    appType: 'custom',
    plugins: [configPlugin],
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    await callback((await server.ssrLoadModule(moduleId)) as Exports);
  } finally {
    await server.close();
  }
}

describe.sequential('gtTanstackStart config module', () => {
  afterEach(() => {
    for (const tempDir of tempDirs.splice(0)) {
      fs.rmSync(tempDir, { force: true, recursive: true });
    }
  });

  it('exports gt.config.json without reloading it on change', async () => {
    const { configPlugin, root } = createProject({
      'gt.config.json': gtConfig(),
    });

    const { code, watchFiles } = await loadConfigModuleCode(configPlugin, root);

    expect(code).toContain(
      `export const config = ${JSON.stringify(JSON.parse(gtConfig()))};`
    );
    // SSR keeps its first GT config, so reloading only this module would
    // give the browser a config the server does not use.
    expect(watchFiles).toEqual([]);
  });

  it('resolves locale routing to the enabled module only when localeRouting is on', async () => {
    const routed = createProject({
      'gt.config.json': JSON.stringify({
        ...JSON.parse(gtConfig()),
        localeRouting: true,
      }),
    });
    const unrouted = createProject({ 'gt.config.json': gtConfig() });

    expect(
      await resolveLocaleRouting(routed.configPlugin, routed.root, 'build')
    ).toEqual({
      id: `${LOCALE_ROUTING_MODULE_ID}.enabled`,
      importer: IMPORTER,
    });
    expect(
      await resolveLocaleRouting(unrouted.configPlugin, unrouted.root, 'build')
    ).toEqual({
      id: `${LOCALE_ROUTING_MODULE_ID}.disabled`,
      importer: IMPORTER,
    });
  });

  it('resolves locale routing from the config the config module serves', async () => {
    const { configPlugin, root } = createProject({
      'gt.config.json': gtConfig(),
    });
    await loadConfigModuleCode(configPlugin, root);
    fs.writeFileSync(
      path.join(root, 'gt.config.json'),
      JSON.stringify({ ...JSON.parse(gtConfig()), localeRouting: true })
    );

    // SSR keeps the first config, so the browser must not start routing.
    expect(await resolveLocaleRouting(configPlugin, root)).toEqual({
      id: `${LOCALE_ROUTING_MODULE_ID}.disabled`,
      importer: IMPORTER,
    });
  });

  it('leaves API keys out of the config module and warns', async () => {
    const { configPlugin, root } = createProject({
      'gt.config.json': JSON.stringify({
        defaultLocale: 'en',
        locales: ['en', 'fr'],
        apiKey: 'SENTINEL_API',
        devApiKey: 'SENTINEL_DEV',
      }),
    });

    const { code, warnOnce } = await loadConfigModuleCode(configPlugin, root);

    // The same module is served to the browser.
    expect(code).not.toContain('SENTINEL_API');
    expect(code).not.toContain('SENTINEL_DEV');
    expect(code).toContain('"defaultLocale":"en"');
    expect(warnOnce).toHaveBeenCalledOnce();
    expect(warnOnce.mock.calls[0][0]).toContain(
      'gt.config.json contains an API key'
    );
  });

  it('generates the loader for each app root that shares a config', async () => {
    const withLoader = createProject({
      'gt.config.json': gtConfig('src/_gt/[locale].json'),
      'src/loadTranslations.ts': 'export default async () => ({});\n',
    });
    const withoutLoader = createProject(
      {},
      path.join(withLoader.root, 'gt.config.json')
    );

    const { code: custom } = await loadConfigModuleCode(
      withLoader.configPlugin,
      withLoader.root
    );
    const { code: generated } = await loadConfigModuleCode(
      withoutLoader.configPlugin,
      withoutLoader.root
    );

    expect(custom).toContain('/src/loadTranslations.ts');
    expect(generated).not.toContain('/src/loadTranslations.ts');
    expect(generated).toContain('import.meta.glob');
  });

  it('resolves the translation output from each working directory', async () => {
    const { configPlugin, root } = createProject({
      'gt.config.json': gtConfig('src/_gt/[locale].json'),
    });
    const cwd = vi
      .spyOn(process, 'cwd')
      .mockReturnValue(path.join(root, 'app'));
    const [nestedPlugin] = gtTanstackStart({
      config: path.join(root, 'gt.config.json'),
      experimentalCompilerOptions: { type: 'none' },
    });
    cwd.mockRestore();

    const { code: fromRoot } = await loadConfigModuleCode(configPlugin, root);
    const { code: fromApp } = await loadConfigModuleCode(nestedPlugin, root);

    expect(fromRoot).toContain('"/src/_gt/*.json"');
    expect(fromApp).toContain('"/app/src/_gt/*.json"');
  });

  it('keeps serving the first config for the rest of the process', async () => {
    const { configPlugin, root } = createProject({
      'gt.config.json': gtConfig(),
    });
    const { code: first } = await loadConfigModuleCode(configPlugin, root);
    fs.writeFileSync(
      path.join(root, 'gt.config.json'),
      JSON.stringify({ defaultLocale: 'en', locales: ['en', 'de'] })
    );

    const { code: reloaded } = await loadConfigModuleCode(configPlugin, root);
    // A Vite in-process restart creates a new plugin instance.
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root);
    const [restartedPlugin] = gtTanstackStart({
      experimentalCompilerOptions: { type: 'none' },
    });
    cwd.mockRestore();
    const { code: restarted } = await loadConfigModuleCode(
      restartedPlugin,
      root
    );

    expect(reloaded).toBe(first);
    expect(restarted).toBe(first);
  });

  it('reads the config fresh for each build', async () => {
    const { configPlugin, root } = createProject({
      'gt.config.json': gtConfig(),
    });
    const { code: first } = await loadConfigModuleCode(
      configPlugin,
      root,
      'build'
    );
    fs.writeFileSync(
      path.join(root, 'gt.config.json'),
      JSON.stringify({ defaultLocale: 'en', locales: ['en', 'de'] })
    );

    const { code: rebuilt } = await loadConfigModuleCode(
      configPlugin,
      root,
      'build'
    );

    expect(rebuilt).not.toBe(first);
    expect(rebuilt).toContain('"de"');
  });

  it.each([
    { config: 'gt.config.json', changed: 'gt.config.json' },
    { config: 'config/gt.config.json', changed: 'config/gt.config.json' },
  ])(
    'warns that $changed changes need a dev server restart',
    ({ config, changed }) => {
      const { configPlugin, root } = createProject(
        { [config]: gtConfig() },
        config
      );
      const configFile = path.join(root, config);
      const add = vi.fn();
      const on = vi.fn();
      const warn = vi.fn();
      const configureServer = configPlugin.configureServer;
      if (typeof configureServer !== 'function') {
        throw new Error('Expected a configureServer hook');
      }

      configureServer.call(
        {} as ThisParameterType<typeof configureServer>,
        {
          watcher: { add, on },
          config: { logger: { warn } },
        } as unknown as Parameters<typeof configureServer>[0]
      );

      expect(add).toHaveBeenCalledWith(configFile);
      const [[event, onChange]] = on.mock.calls as [
        [string, (file: string) => void],
      ];
      expect(event).toBe('change');

      onChange(path.join(root, 'src/routes/index.tsx'));
      expect(warn).not.toHaveBeenCalled();

      onChange(configFile);
      expect(warn).toHaveBeenCalledOnce();
      expect(warn.mock.calls[0][0]).toMatch(
        new RegExp(
          `^gt-tanstack-start Warning: ${changed} changed, but the running dev server keeps the version it read at startup\\.`
        )
      );
      expect(warn.mock.calls[0][0]).toContain(
        'Stop the dev server and start it again'
      );
    }
  );

  it('uses the CDN when gt.config.json has no local output', async () => {
    const { configPlugin, root } = createProject({
      'gt.config.json': gtConfig(),
    });

    const { code } = await loadConfigModuleCode(configPlugin, root);
    expect(code).toContain('export const loadTranslations = undefined;');

    await withConfigModule(configPlugin, root, async (module) => {
      expect(module.config).toEqual(JSON.parse(gtConfig()));
      expect(module.loadTranslations).toBeUndefined();
    });
  });

  it.each([
    {
      name: 'default export',
      file: 'src/loadTranslations.ts',
      source:
        'export default async (locale: string) => ({ from: "default", locale });',
      expected: { from: 'default', locale: 'fr' },
    },
    {
      name: 'named export',
      file: 'src/loadTranslations.js',
      source:
        'export async function loadTranslations(locale) { return { from: "named", locale }; }',
      expected: { from: 'named', locale: 'fr' },
    },
  ])(
    'prefers a custom loader $name over the local output',
    async ({ file, source, expected }) => {
      const { configPlugin, root } = createProject({
        'gt.config.json': gtConfig('src/_gt/[locale].json'),
        'src/_gt/fr.json': JSON.stringify({ from: 'output' }),
        [file]: source,
      });

      const { code } = await loadConfigModuleCode(configPlugin, root);
      expect(code).toContain(
        `import * as loadTranslationsModule from ${JSON.stringify(`/${file}`)};`
      );
      expect(code).not.toContain('import.meta.glob');

      await withConfigModule(configPlugin, root, async (module) => {
        await expect(module.loadTranslations?.('fr')).resolves.toEqual(
          expected
        );
      });
    }
  );

  it('reports a custom loader without a loadTranslations function', async () => {
    const { configPlugin, root } = createProject({
      'gt.config.json': gtConfig('src/_gt/[locale].json'),
      'src/_gt/fr.json': JSON.stringify({ from: 'output' }),
      'src/loadTranslations.ts': 'export const load = async () => ({});',
    });

    const loading = withConfigModule(configPlugin, root, async () => {});
    await expect(loading).rejects.toThrow(/^gt-tanstack-start Error: /);
    await expect(loading).rejects.toThrow('src/loadTranslations.ts');
    await expect(loading).rejects.toThrow(
      'export a default or named loadTranslations function'
    );
  });

  it.each([
    {
      name: 'a single [locale] placeholder',
      config: 'gt.config.json',
      output: 'src/_gt/[locale].json',
      file: 'src/_gt/fr.json',
      glob: '/src/_gt/*.json',
    },
    {
      name: 'repeated [locale] placeholders',
      config: 'gt.config.json',
      output: 'src/_gt/[locale]/[locale].json',
      file: 'src/_gt/fr/fr.json',
      glob: '/src/_gt/*/*.json',
    },
    {
      name: 'glob characters in the literal path',
      config: 'gt.config.json',
      output: 'src/_gt-{old,new}\\x/[locale].json',
      file: 'src/_gt-{old,new}\\x/fr.json',
      glob: '/src/_gt-\\{old,new\\}\\\\x/*.json',
    },
    {
      // The gt CLI resolves output from the working directory, not the config.
      name: 'a nested config path',
      config: 'config/gt.config.json',
      output: 'src/_gt/[locale].json',
      file: 'src/_gt/fr.json',
      glob: '/src/_gt/*.json',
    },
  ])(
    'loads local translations for $name',
    async ({ config, output, file, glob }) => {
      const { configPlugin, root } = createProject(
        {
          [config]: gtConfig(output),
          [file]: JSON.stringify({ hello: 'bonjour' }),
        },
        config
      );

      const { code } = await loadConfigModuleCode(configPlugin, root);
      expect(code).toContain(`import.meta.glob(${JSON.stringify(glob)}`);

      await withConfigModule(configPlugin, root, async (module) => {
        await expect(module.loadTranslations?.('fr')).resolves.toEqual({
          hello: 'bonjour',
        });
        await expect(module.loadTranslations?.('de')).resolves.toEqual({});
      });
    }
  );

  it('adds runtime settings from the plugin options over gt.config.json', async () => {
    const { configPlugin, root } = createProject(
      {
        'gt.config.json': JSON.stringify({
          defaultLocale: 'en',
          locales: ['en', 'fr'],
          cacheExpiryTime: 1000,
        }),
      },
      'gt.config.json',
      {
        localeCookieName: 'app.locale',
        cacheExpiryTime: null,
        batchConfig: { maxBatchSize: 5 },
        runtimeTranslation: { timeout: 2000 },
        regionCookieName: undefined,
      }
    );

    await withConfigModule(configPlugin, root, async (module) => {
      expect(module.config).toEqual({
        defaultLocale: 'en',
        locales: ['en', 'fr'],
        cacheExpiryTime: null,
        localeCookieName: 'app.locale',
        batchConfig: { maxBatchSize: 5 },
        runtimeTranslation: { timeout: 2000 },
      });
      expect(module).not.toHaveProperty('dictionary');
      expect(module).not.toHaveProperty('loadDictionary');
    });
    await withCompatConfigModule(configPlugin, root, async (module) => {
      expect(module.dictionary).toBeUndefined();
      expect(module.loadDictionary).toBeUndefined();
    });
  });

  it.each([
    {
      name: 'a default dictionary.json in the app root',
      files: { 'dictionary.json': '{"greeting":"Hello"}' },
      options: {},
    },
    {
      name: 'a default src/dictionary.ts named export',
      files: {
        'src/dictionary.ts': 'export const dictionary = { greeting: "Hello" };',
      },
      options: {},
    },
    {
      name: 'the dictionary option',
      files: {
        'i18n/messages.ts': 'export default { greeting: "Hello" };',
        'dictionary.json': '{"greeting":"ignored"}',
      },
      options: { dictionary: 'i18n/messages.ts' },
    },
  ])('exports $name', async ({ files, options }) => {
    const { configPlugin, root } = createProject(
      { 'gt.config.json': gtConfig(), ...files },
      'gt.config.json',
      options
    );

    await withCompatConfigModule(configPlugin, root, async (module) => {
      expect(module.dictionary).toEqual({ greeting: 'Hello' });
    });
  });

  it.each([
    {
      name: 'a default src/loadDictionary.ts',
      files: {
        'src/loadDictionary.ts':
          'export default async (locale: string) => ({ locale });',
      },
      options: {},
    },
    {
      name: 'the loadDictionaryPath option',
      files: {
        'i18n/dictionaries.js':
          'export async function loadDictionary(locale) { return { locale }; }',
      },
      options: { loadDictionaryPath: 'i18n/dictionaries.js' },
    },
  ])('exports the dictionary loader from $name', async ({ files, options }) => {
    const { configPlugin, root } = createProject(
      { 'gt.config.json': gtConfig(), ...files },
      'gt.config.json',
      options
    );

    await withCompatConfigModule(configPlugin, root, async (module) => {
      await expect(module.loadDictionary?.('fr')).resolves.toEqual({
        locale: 'fr',
      });
    });
  });

  it('prefers the loadTranslationsPath option over the default loader', async () => {
    const { configPlugin, root } = createProject(
      {
        'gt.config.json': gtConfig('src/_gt/[locale].json'),
        'src/loadTranslations.ts':
          'export default async () => ({ from: "default" });',
        'i18n/load.ts':
          'export const loadTranslations = async (locale: string) => ({ from: "option", locale });',
      },
      'gt.config.json',
      { loadTranslationsPath: 'i18n/load.ts' }
    );

    await withConfigModule(configPlugin, root, async (module) => {
      await expect(module.loadTranslations?.('fr')).resolves.toEqual({
        from: 'option',
        locale: 'fr',
      });
    });
  });

  it('reports a path option that names a missing file', async () => {
    const { configPlugin, root } = createProject(
      { 'gt.config.json': gtConfig() },
      'gt.config.json',
      { loadDictionaryPath: 'i18n/missing.ts' }
    );

    await expect(loadConfigModuleCode(configPlugin, root)).rejects.toThrow(
      /^gt-tanstack-start Error: The gtTanstackStart\(\) loadDictionaryPath option points to i18n\/missing\.ts, which does not exist/
    );
  });

  it('reports a dictionary file without a dictionary export', async () => {
    const { configPlugin, root } = createProject({
      'gt.config.json': gtConfig(),
      'src/dictionary.ts': 'export const messages = {};',
    });

    const loading = withCompatConfigModule(configPlugin, root, async () => {});
    await expect(loading).rejects.toThrow(
      'src/dictionary.ts does not export a dictionary'
    );
    await expect(loading).rejects.toThrow(
      'export a default or named dictionary object'
    );
  });

  it('warns when a restart changes the plugin options it keeps serving', async () => {
    const { configPlugin, root } = createProject({
      'gt.config.json': gtConfig(),
    });
    const { code: first } = await loadConfigModuleCode(configPlugin, root);
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root);
    const [restartedPlugin] = gtTanstackStart({
      experimentalCompilerOptions: { type: 'none' },
      localeCookieName: 'app.locale',
    });
    cwd.mockRestore();

    const { code, warnOnce } = await loadConfigModuleCode(
      restartedPlugin,
      root
    );

    expect(code).toBe(first);
    expect(warnOnce).toHaveBeenCalledOnce();
    expect(warnOnce.mock.calls[0][0]).toContain(
      'The gtTanstackStart() options changed, but the running dev server keeps the version it read at startup'
    );
  });

  it('reports a malformed gt.config.json when the plugin is created', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-tanstack-start-'));
    tempDirs.push(root);
    const config = path.join(root, 'gt.config.json');
    fs.writeFileSync(config, '{ "locales": [');

    expect(() => gtTanstackStart({ config })).toThrow(
      /^gt-tanstack-start Error: .*gt\.config\.json/
    );
    expect(() => gtTanstackStart({ config })).toThrow(config);
  });

  it('reports a malformed gt.config.json when the config module loads', async () => {
    const { configPlugin, root } = createProject({
      'gt.config.json': gtConfig(),
    });
    const config = path.join(root, 'gt.config.json');
    fs.writeFileSync(config, '{ "locales": [');

    const loading = loadConfigModuleCode(configPlugin, root);
    await expect(loading).rejects.toThrow(/^gt-tanstack-start Error: /);
    await expect(loading).rejects.toThrow(config);
  });
});
