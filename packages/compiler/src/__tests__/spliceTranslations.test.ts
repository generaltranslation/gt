/**
 * `delivery` through the real plugin: its options, what the transform writes
 * in a build that splices translations, and production Vite builds.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UnpluginOptions } from 'unplugin';
import { createGTEdgeHandler } from 'gt-edge';
import { createFsAssetStore } from 'gt-edge/node';
import { verifyBuildOutput } from 'gt-edge/static';
import {
  defaultEnableI18nCookieName,
  defaultLocaleCookieName,
} from 'gt-i18n/internal/cookies';
import gtUnplugin from '../index';
import type { GTDeliveryConfig, GTUnpluginOptions } from '../index';
import { transformOf } from './transformWithPlugin';

const GT_REACT_PACKAGE = fileURLToPath(
  new URL('../../node_modules/gt-react/package.json', import.meta.url)
);

type ViteBuild = (config: Record<string, unknown>) => Promise<unknown>;

/** Vite, from gt-react's install, which builds with it. */
async function loadViteBuild(): Promise<ViteBuild> {
  const vitePath = createRequire(GT_REACT_PACKAGE).resolve('vite');
  const vite = (await import(pathToFileURL(vitePath).href)) as {
    build: ViteBuild;
  };
  return vite.build;
}

let root: string;
const gtConfig = () => ({
  defaultLocale: 'en',
  locales: ['en', 'fr', 'zh'],
  files: { gt: { output: path.join(root, 'src/_gt/[locale].json') } },
});

beforeEach(() => {
  root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'gt-compiler-splice-'))
  );
  vi.stubEnv('NODE_ENV', 'production');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(globalThis, '__generaltranslation');
  fs.rmSync(root, { force: true, recursive: true });
});

function createPlugins(
  options: GTUnpluginOptions,
  framework: 'vite' | 'webpack' = 'vite'
): UnpluginOptions[] {
  const plugins = gtUnplugin.raw(options, { framework });
  return Array.isArray(plugins) ? plugins : [plugins];
}

async function transform(
  options: GTUnpluginOptions,
  code: string,
  file = 'App.jsx',
  plugin = createPlugins(options)[0],
  transformOptions?: { ssr?: boolean }
): Promise<string> {
  const result = await (
    transformOf(plugin) as (
      this: unknown,
      code: string,
      id: string,
      options?: { ssr?: boolean }
    ) => ReturnType<ReturnType<typeof transformOf>>
  ).call({}, code, path.join(root, file), transformOptions);
  if (!result) throw new Error(`${file} was not transformed`);
  return typeof result === 'string' ? result : result.code;
}

function buildStart(plugin: UnpluginOptions): unknown {
  return (plugin.buildStart as () => unknown).call({});
}

type ViteHooks = {
  config(
    config: object,
    env: { command: string }
  ): {
    build: {
      modulePreload: {
        resolveDependencies(
          filename: string,
          dependencies: string[],
          context: { hostType: 'html' | 'js' }
        ): string[];
      };
    };
  } | void;
  configResolved(config: object): void;
  generateBundle: {
    handler(this: object, options: object, bundle: object): Promise<void>;
  };
};

const viteHooks = (plugin: UnpluginOptions) =>
  plugin.vite as unknown as ViteHooks;

const resolvedConfig = (base = '/') => ({
  command: 'build',
  root,
  base,
  build: { outDir: 'dist', sourcemap: false },
});

describe('delivery options', () => {
  it('splits by chunk with delivery split, as experimentalSplitTranslations does', () => {
    const delivery = createPlugins({
      gtConfig: gtConfig(),
      delivery: { mode: 'split', naming: 'map' },
    });
    const legacy = createPlugins({
      gtConfig: gtConfig(),
      experimentalSplitTranslations: { naming: 'map' },
    });
    expect(delivery.map((plugin) => plugin.name)).toEqual([
      '@generaltranslation/GT_PLUGIN',
      '@generaltranslation/GT_PLUGIN:chunk-translations',
    ]);
    expect(legacy.map((plugin) => plugin.name)).toEqual(
      delivery.map((plugin) => plugin.name)
    );
    expect(Object.keys(delivery[0].vite ?? {})).toEqual(
      Object.keys(legacy[0].vite ?? {})
    );
  });

  it.each<GTDeliveryConfig>([{ mode: 'inline' }, { mode: 'splice' }])(
    'does not split by chunk with delivery %o',
    (delivery) => {
      const plugins = createPlugins({ gtConfig: gtConfig(), delivery });
      expect(plugins).toHaveLength(1);
    }
  );

  it('adds the splice hooks with delivery splice', () => {
    const [plugin] = createPlugins({
      gtConfig: gtConfig(),
      delivery: { mode: 'splice' },
    });
    expect(Object.keys(plugin.vite ?? {}).sort()).toEqual([
      'augmentChunkHash',
      'closeBundle',
      'config',
      'configResolved',
      'generateBundle',
      'renderChunk',
      'renderStart',
    ]);
  });

  it('fails a production build given both delivery and experimentalSplitTranslations', () => {
    const [plugin] = createPlugins({
      gtConfig: gtConfig(),
      delivery: { mode: 'split' },
      experimentalSplitTranslations: {},
    });
    expect(() => buildStart(plugin)).toThrow(
      'Both delivery and experimentalSplitTranslations are set'
    );
    vi.stubEnv('NODE_ENV', 'development');
    expect(() => buildStart(plugin)).not.toThrow();
  });

  it('fails a production build that splices with another bundler', () => {
    const [plugin] = createPlugins(
      { gtConfig: gtConfig(), delivery: { mode: 'splice' } },
      'webpack'
    );
    expect(() => buildStart(plugin)).toThrow('with webpack');
  });

  it('fails a production build that splices under a base other than /', async () => {
    const [plugin] = createPlugins({ gtConfig: gtConfig(), ...SPLICE });
    viteHooks(plugin).configResolved(resolvedConfig('/app/'));
    await expect(buildStart(plugin)).rejects.toThrow(
      "delivery: 'splice' currently requires Vite base to be '/'"
    );
    viteHooks(plugin).configResolved({
      ...resolvedConfig('/app/'),
      build: { outDir: 'dist', sourcemap: false, ssr: true },
    });
    await expect(buildStart(plugin)).resolves.toBeUndefined();
  });

  it('keeps module preloads of lazy chunks out of chunks, and in documents', () => {
    const [plugin] = createPlugins({ gtConfig: gtConfig(), ...SPLICE });
    const { config } = viteHooks(plugin);
    const resolve = config({}, { command: 'build' })!.build.modulePreload
      .resolveDependencies;
    const dependencies = ['assets/Lazy-a.js', 'assets/Lazy-b.css'];
    expect(resolve('main.js', dependencies, { hostType: 'js' })).toEqual([
      'assets/Lazy-b.css',
    ]);
    expect(resolve('index.html', dependencies, { hostType: 'html' })).toEqual(
      dependencies
    );
    expect(config({}, { command: 'serve' })).toBe(undefined);
    expect(
      config({ build: { modulePreload: false } }, { command: 'build' })
    ).toBe(undefined);
  });
});

const SPLICE: GTUnpluginOptions = {
  delivery: { mode: 'splice' },
};
const SLOT = /"@gt\/slot:([0-9a-f]{16})"/g;

const RELOAD =
  '_reload: typeof window !== "undefined" ? window.__gtR : undefined, ';
const DOCUMENT_LOCALE =
  '...(typeof window !== "undefined" && window.__gtL ? { locale: window.__gtL } : {}), ';

describe('the transform of a build that splices translations', () => {
  it('passes the slot of each <T> and static t template, and drops the catalog loader', async () => {
    const code = await transform(
      { ...SPLICE, gtConfig: gtConfig() },
      `import { T, initializeGTSPA, useGT, t } from 'gt-react';
initializeGTSPA({ locales: ['en', 'fr'], loadTranslations: (locale) => import(\`./_gt/\${locale}.json\`) });
export const label = () => t\`Save\`;
export function App({ name }) {
  const t = useGT();
  return <main><T>Hello world</T>{t\`Hi, \${{ name }}!\`}</main>;
}`
    );
    const slots = [...code.matchAll(SLOT)].map((match) => match[1]);
    expect(slots).toHaveLength(3);
    expect(code).toContain(
      `t({ $_tree: "@gt/slot:${slots[0]}", $_spliced: true })`
    );
    expect(code).toContain(
      `<T _spliced="@gt/slot:${slots[1]}">Hello world</T>`
    );
    expect(code).toContain(
      `t({ $_tree: "@gt/slot:${slots[2]}", $_spliced: true }, { name })`
    );
    expect(code).not.toContain('$_hash');
    expect(code).not.toContain('_hash=');
    expect(code).not.toContain('loadTranslations');
  });

  it('keeps a hash the file wrote, and the msg form', async () => {
    const code = await transform(
      { ...SPLICE, gtConfig: gtConfig() },
      `import { T, msg } from 'gt-react';
export const label = msg\`Label\`;
export const App = () => <T _hash="written">Hello</T>;`
    );
    expect(code).not.toContain('@gt/slot:');
    expect(code).toContain('_hash="written"');
    expect(code).toMatch(/msg\(\{\s*\$_hash: "[0-9a-f]{16}"\s*\}\)`Label`/);
  });

  it.each([
    [
      'initializeGTSPA({ ...gtConfig, loadTranslations })',
      `${RELOAD}...gtConfig, ${DOCUMENT_LOCALE}loadTranslations: undefined, `,
    ],
    [
      "initializeGTSPA({ ...gtConfig, locales: ['en'] })",
      `${RELOAD}...gtConfig, locales: ['en'], ${DOCUMENT_LOCALE}loadTranslations: undefined, `,
    ],
    [
      "initializeGTSPA({ projectId: 'proj_123', cacheUrl: 'https://cdn' })",
      `${RELOAD}projectId: 'proj_123', ${DOCUMENT_LOCALE}`,
    ],
    [
      'initializeGTSPA({ _reload: customReload })',
      `_reload: customReload, ${DOCUMENT_LOCALE}`,
    ],
    ['initializeGTSPA()', `${RELOAD}${DOCUMENT_LOCALE}`],
    [
      'initializeGTSPA(gtConfig)',
      `${RELOAD}...gtConfig, ${DOCUMENT_LOCALE}loadTranslations: undefined, `,
    ],
    [
      "initializeGTSPA({ ...gtConfig, locale: 'en' })",
      `${RELOAD}...gtConfig, locale: 'en', ${DOCUMENT_LOCALE}loadTranslations: undefined, `,
    ],
  ])('loads no catalog from %s', async (call, kept) => {
    const code = await transform(
      { ...SPLICE, gtConfig: gtConfig() },
      `import { initializeGTSPA } from 'gt-react';
import gtConfig from './gt.config.json';
import loadTranslations from './loadTranslations';
const customReload = () => {};
${call};`
    );
    expect(code).toContain(`initializeGTSPA({ ${kept}cacheUrl: null })`);
  });

  it.each([['gt.initializeGTSPA'], ["gt['initializeGTSPA']"]])(
    'loads no catalog from %s through a namespace import',
    async (callee) => {
      const code = await transform(
        { ...SPLICE, gtConfig: gtConfig() },
        `import * as gt from 'gt-react';
import gtConfig from './gt.config.json';
${callee}({ ...gtConfig, cacheUrl: 'https://cdn', loadTranslations: (locale) => import(\`./_gt/\${locale}.json\`) });
function local(gt) { gt.initializeGTSPA({ loadTranslations: 'kept' }); }`
      );
      expect(code).not.toContain('import(');
      expect(code).not.toContain('https://cdn');
      expect(code).toContain(
        `${callee}({ ${RELOAD}...gtConfig, ${DOCUMENT_LOCALE}loadTranslations: undefined, cacheUrl: null })`
      );
      expect(code).toContain(
        "gt.initializeGTSPA({ loadTranslations: 'kept' })"
      );
    }
  );

  it('passes the slot of each static t template read off a namespace import', async () => {
    const code = await transform(
      { ...SPLICE, gtConfig: gtConfig() },
      `import * as gt from 'gt-react';
export const save = () => gt.t\`Save\`;
export const button = () => gt['t']({ context: 'btn' })\`Save\`;
export function App({ count }) {
  const t = gt.useGT();
  return t\`You have \${gt.plural({ count }, { one: 'one item', other: '# items' })}\`;
}
export function local(gt) { return gt.t\`Save\`; }`
    );
    const slots = [...code.matchAll(SLOT)].map((match) => match[1]);
    expect(new Set(slots).size).toBe(3);
    expect(code).toContain(
      `gt.t({ $_tree: "@gt/slot:${slots[0]}", $_spliced: true })`
    );
    expect(code).toContain(
      `gt['t']({ $_tree: "@gt/slot:${slots[1]}", $_spliced: true, context: "btn" })`
    );
    expect(code).toContain(
      `t({ $_tree: "@gt/slot:${slots[2]}", $_spliced: true }, { count })`
    );
    expect(code).toContain('return gt.t`Save`;}');
    expect(code).not.toContain('$_hash');
  });

  it('takes the loader out of a const object literal that only the call reads', async () => {
    const code = await transform(
      { ...SPLICE, gtConfig: gtConfig() },
      `import { initializeGTSPA } from 'gt-react';
const settings = { locales: ['en', 'fr'], cacheUrl: 'https://cdn', loadTranslations: (locale) => import(\`./_gt/\${locale}.json\`) };
function start() {
  const spread = { defaultLocale: 'en', loadTranslations: (locale) => import(\`./_gt/\${locale}.json\`) };
  initializeGTSPA({ ...spread });
}
initializeGTSPA(settings);
start();`
    );
    expect(code).not.toContain('import(');
    expect(code).not.toContain('https://cdn');
    expect(code).toContain("const settings = { locales: ['en', 'fr'] };");
    expect(code).toContain("const spread = { defaultLocale: 'en' };");
    expect(code).toContain(
      `initializeGTSPA({ ${RELOAD}...settings, ${DOCUMENT_LOCALE}loadTranslations: undefined, cacheUrl: null })`
    );
    expect(code).toContain(
      `initializeGTSPA({ ${RELOAD}...spread, ${DOCUMENT_LOCALE}loadTranslations: undefined, cacheUrl: null })`
    );
  });

  it.each([
    [
      'exported',
      'export const settings = SETTINGS;\ninitializeGTSPA(settings);',
    ],
    [
      'exported by name',
      'const settings = SETTINGS;\nexport { settings };\ninitializeGTSPA({ ...settings });',
    ],
    [
      'read elsewhere',
      'const settings = SETTINGS;\ninitializeGTSPA(settings);\nconsole.log(settings);',
    ],
    ['reassignable', 'let settings = SETTINGS;\ninitializeGTSPA(settings);'],
  ])(
    'keeps the loader of settings %s, and loads no catalog at the call',
    async (_, source) => {
      const code = await transform(
        { ...SPLICE, gtConfig: gtConfig() },
        `import { initializeGTSPA } from 'gt-react';
${source.replace('SETTINGS', '{ loadTranslations: (locale) => import(`./_gt/${locale}.json`) }')}`
      );
      expect(code).toContain('import(');
      expect(code).toContain(
        `...settings, ${DOCUMENT_LOCALE}loadTranslations: undefined, cacheUrl: null })`
      );
    }
  );

  it('writes hashes and keeps the catalog loader in a server transform', async () => {
    const code = await transform(
      { ...SPLICE, gtConfig: gtConfig() },
      `import { T, initializeGTSPA, useGT } from 'gt-react';
initializeGTSPA({ loadTranslations: (locale) => import(\`./_gt/\${locale}.json\`) });
export function App() {
  const t = useGT();
  return <main><T>Hello world</T>{t\`Save\`}</main>;
}`,
      'App.jsx',
      undefined,
      { ssr: true }
    );
    expect(code).not.toContain('@gt/slot:');
    expect(code).toMatch(/<T _hash="[0-9a-f]{16}">Hello world<\/T>/);
    expect(code).toMatch(/\$_hash: "[0-9a-f]{16}"/);
    expect(code).toContain('loadTranslations');
    expect(code).not.toContain('cacheUrl');
  });

  it('warns of call sites that read their translation by hash', async () => {
    const [plugin] = createPlugins({ ...SPLICE, gtConfig: gtConfig() });
    await transform(
      SPLICE,
      `import { msg, useGT } from 'gt-react';
export const label = msg\`Label\`;
export function App({ user }) {
  const t = useGT();
  return t\`Hi, \${user.name}!\`;
}`,
      'App.jsx',
      plugin
    );
    await transform(
      SPLICE,
      `import * as gt from 'gt-react';
export const label = gt.msg\`Label\`;`,
      'Namespace.jsx',
      plugin
    );
    viteHooks(plugin).configResolved(resolvedConfig());
    await buildStart(plugin);
    await viteHooks(plugin).generateBundle.handler.call(
      { emitFile() {} },
      {},
      {}
    );
    const warning = vi
      .mocked(console.warn)
      .mock.calls.map(([message]) => String(message))
      .find((message) => message.includes('cannot be spliced'));
    expect(warning).toContain('App.jsx (msg template)');
    expect(warning).toContain('App.jsx (t template that is not static)');
    expect(warning).toContain('Namespace.jsx (msg template)');
    expect(warning).toContain('source text in every target locale');
  });

  it('writes hashes in development', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const code = await transform(
      { ...SPLICE, gtConfig: gtConfig(), precomputeMessages: false },
      `import { T } from 'gt-react';
export const App = () => <T>Hello</T>;`
    );
    expect(code).toMatch(/<T _hash="[0-9a-f]{16}">Hello<\/T>/);
  });
});

const MAIN = `import { T, initializeGTSPA, useGT, plural } from 'gt-react';
initializeGTSPA({
  defaultLocale: 'en',
  locales: ['en', 'fr', 'zh'],
  loadTranslations: (locale) => import(\`./_gt/\${locale}.json\`),
});
export function App({ count }) {
  const t = useGT();
  return [
    <T>Hello world</T>,
    t\`Save\`,
    t\`You have \${plural({ count }, { one: 'one item', other: '# items' })}\`,
  ];
}
import('./Lazy.jsx').then((module) => console.log(module.Lazy, App));
`;
const LAZY = `import { T, useGT } from 'gt-react';
export function Lazy() {
  const t = useGT();
  return [<T>Lazy page</T>, t\`Lazy save\`];
}
`;
const GT_REACT_STUB = `export const T = (props) => props;
export const useGT = () => (message) => message;
export const plural = () => undefined;
export function initializeGTSPA(config) { globalThis.config = config; }
export const t = (message) => message.$_tree;
`;
const JSX_RUNTIME_STUB = `export const jsx = (type, props) => ({ type, props });
export const jsxs = jsx;
export const Fragment = 'fragment';
`;

function writeApp(): Record<string, string> {
  const files: Record<string, string> = {
    'index.html':
      '<!doctype html><html><head><title>App</title></head><body><script type="module" src="/src/main.jsx"></script></body></html>',
    'src/main.jsx': MAIN,
    'src/Lazy.jsx': LAZY,
    'stubs/gt-react.js': GT_REACT_STUB,
    'stubs/jsx-runtime.js': JSX_RUNTIME_STUB,
  };
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }
  return files;
}

/** The slots of a file's call sites, in the order they are written. */
async function findSlots(code: string, file: string): Promise<string[]> {
  const transformed = await transform(
    { ...SPLICE, gtConfig: gtConfig() },
    code,
    file
  );
  return [...transformed.matchAll(SLOT)].map((match) => match[1]);
}

function writeTranslations(locale: string, translations: object) {
  fs.mkdirSync(path.join(root, 'src/_gt'), { recursive: true });
  fs.writeFileSync(
    path.join(root, `src/_gt/${locale}.json`),
    JSON.stringify(translations)
  );
}

function readTree(directory: string): Record<string, string> {
  const files: Record<string, string> = {};
  const walk = (at: string) => {
    for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
      const file = path.join(at, entry.name);
      if (entry.isDirectory()) walk(file);
      else
        files[path.relative(directory, file)] = fs.readFileSync(file, 'utf8');
    }
  };
  walk(directory);
  return Object.fromEntries(
    Object.entries(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  );
}

type Manifest = {
  headerLocation: string;
  chunks: Record<
    string,
    { locales: Record<string, { hash: string; headerFile: string }> }
  >;
  documents: Record<string, string>;
};

describe('a production Vite build that splices translations', () => {
  async function setUp() {
    writeApp();
    const [hello, save, items] = await findSlots(MAIN, 'src/main.jsx');
    const [lazyPage, lazySave] = await findSlots(LAZY, 'src/Lazy.jsx');
    writeTranslations('fr', {
      [hello]: 'Bonjour le monde',
      [save]: 'Enregistrer',
      [items]: [
        'Vous avez ',
        ['count', 'plural', { one: 'un article', other: [0, ' articles'] }],
      ],
      [lazyPage]: 'Page différée',
      [lazySave]: 'Enregistrer différé',
    });
    writeTranslations('zh', { [hello]: '你好世界', [save]: '保存' });
    return {
      build: await loadViteBuild(),
      slots: { hello, save, items, lazyPage, lazySave },
    };
  }

  /** A header's JSON: its slots in the order of their hashes. */
  const slotsJson = (slots: [hash: string, value: unknown][]) =>
    JSON.stringify(
      [...slots]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([, value]) => value)
    );

  const noPolyfill = { build: { modulePreload: { polyfill: false } } };

  async function buildApp(
    build: ViteBuild,
    delivery: GTDeliveryConfig,
    { build: buildOptions, ...config }: Record<string, unknown> = {}
  ): Promise<Record<string, string>> {
    const outDir = path.join(root, 'dist');
    await build({
      root,
      configFile: false,
      logLevel: 'silent',
      mode: 'production',
      esbuild: { jsx: 'automatic' },
      resolve: {
        alias: {
          'gt-react': path.join(root, 'stubs/gt-react.js'),
          'react/jsx-runtime': path.join(root, 'stubs/jsx-runtime.js'),
        },
      },
      build: {
        outDir,
        emptyOutDir: true,
        sourcemap: true,
        ...(buildOptions as object),
      },
      plugins: [gtUnplugin.vite({ gtConfig: gtConfig(), delivery })],
      ...config,
    });
    return readTree(outDir);
  }

  it.each([['chunk'], ['locale']] as const)(
    'serves each locale with gt-edge, with hashStrategy %s',
    async (hashStrategy) => {
      const { build, slots } = await setUp();
      const delivery: GTDeliveryConfig = { mode: 'splice', hashStrategy };
      const files = await buildApp(build, delivery);
      expect(await buildApp(build, delivery)).toEqual(files);

      const manifest = JSON.parse(
        files['_gt-headers/manifest.json']
      ) as Manifest;
      expect(manifest.headerLocation).toBe('first-line');
      const chunks = Object.keys(manifest.chunks);
      expect(chunks).toHaveLength(2);
      for (const chunk of chunks) {
        expect(files[chunk.slice(1)]).toMatch(/^const __gt=\[[^\n]*\];\n/);
        // The header line maps to nothing
        expect(JSON.parse(files[`${chunk.slice(1)}.map`]).mappings).toMatch(
          /^;/
        );
      }
      const [entry] = chunks.filter((chunk) => chunk.includes('/index-'));
      const [lazy] = chunks.filter((chunk) => chunk.includes('/Lazy-'));
      // Missing in zh: the plural falls back to English, without `one`
      const headerOf = (chunk: string, locale: string) =>
        files[manifest.chunks[chunk].locales[locale].headerFile.slice(1)];
      const englishItems = [
        'You have ',
        ['count', 'plural', { one: 'one item', other: '# items' }],
      ];
      expect(files[entry.slice(1)].split('\n')[0]).toBe(
        `const __gt=${slotsJson([
          [slots.hello, null],
          [slots.save, 'Save'],
          [slots.items, englishItems],
        ])};`
      );
      expect(headerOf(entry, 'fr')).toBe(
        slotsJson([
          [slots.hello, 'Bonjour le monde'],
          [slots.save, 'Enregistrer'],
          [
            slots.items,
            [
              'Vous avez ',
              [
                'count',
                'plural',
                { one: 'un article', other: [0, ' articles'] },
              ],
            ],
          ],
        ])
      );
      expect(headerOf(entry, 'zh')).toBe(
        slotsJson([
          [slots.hello, '你好世界'],
          [slots.save, '保存'],
          [slots.items, { $f: englishItems }],
        ])
      );
      expect(headerOf(lazy, 'zh')).toBe(
        slotsJson([
          [slots.lazyPage, null],
          [slots.lazySave, { $f: 'Lazy save' }],
        ])
      );
      // The catalogs are not bundled
      expect(Object.keys(files).some((file) => file.includes('fr-'))).toBe(
        false
      );
      expect(
        Object.entries(files)
          .filter(([file]) => file.endsWith('.js'))
          .map(([, code]) => code)
          .join('\n')
      ).not.toContain('Bonjour');

      const fr = (chunk: string) => manifest.chunks[chunk].locales.fr.hash;
      if (hashStrategy === 'locale') expect(fr(entry)).toBe(fr(lazy));
      else expect(fr(entry)).not.toBe(fr(lazy));
      expect(manifest.documents).toEqual({
        en: '/index.html',
        fr: '/_gt-headers/fr/index.html',
        zh: '/_gt-headers/zh/index.html',
      });
      const document = files['_gt-headers/fr/index.html'];
      expect(document).toContain(
        `<script type="module" crossorigin src="/_gt/fr/${fr(entry)}${entry}">`
      );
      const importMap = /<head><script type="importmap">(.*?)<\/script>/.exec(
        document
      );
      if (hashStrategy === 'chunk') {
        expect(JSON.parse(importMap![1])).toEqual({
          imports: {
            [`/_gt/fr/${fr(entry)}${lazy}`]: `/_gt/fr/${fr(lazy)}${lazy}`,
            // Lazy imports the entry, which stays one module
            [`/_gt/fr/${fr(lazy)}${entry}`]: `/_gt/fr/${fr(entry)}${entry}`,
            [entry]: `/_gt/fr/${fr(entry)}${entry}`,
            [lazy]: `/_gt/fr/${fr(lazy)}${lazy}`,
          },
        });
      } else {
        expect(importMap).toBe(null);
      }

      const verified = await verifyBuildOutput({
        distDir: path.join(root, 'dist'),
      });
      expect(verified.issues).toEqual([]);
    }
  );

  it('splices the source in place of a translation that does not match it', async () => {
    const { build, slots } = await setUp();
    writeTranslations('zh', {
      [slots.hello]: '你好世界',
      [slots.save]: '保存',
      [slots.items]: [
        '你有 ',
        ['count', 'plural', { other: [['bogus'], ' 件'] }],
      ],
    });
    const files = await buildApp(build, { mode: 'splice' });
    const manifest = JSON.parse(files['_gt-headers/manifest.json']) as Manifest;
    const [entry] = Object.keys(manifest.chunks).filter((chunk) =>
      chunk.includes('/index-')
    );
    expect(files[manifest.chunks[entry].locales.zh.headerFile.slice(1)]).toBe(
      slotsJson([
        [slots.hello, '你好世界'],
        [slots.save, '保存'],
        [
          slots.items,
          {
            $f: [
              'You have ',
              ['count', 'plural', { one: 'one item', other: '# items' }],
            ],
          },
        ],
      ])
    );
    const warning = vi
      .mocked(console.warn)
      .mock.calls.map(([message]) => String(message))
      .find((message) => message.includes('do not match their source'));
    expect(warning).toContain(`zh: ${slots.items} (`);
    expect(warning).toContain('bogus');
  });

  it.each([['chunk'], ['locale']] as const)(
    'writes each locale with emit static, with hashStrategy %s',
    async (hashStrategy) => {
      const { build, slots } = await setUp();
      const delivery: GTDeliveryConfig = {
        mode: 'splice',
        emit: 'static',
        hashStrategy,
      };
      const files = await buildApp(build, delivery);
      expect(await buildApp(build, delivery)).toEqual(files);

      expect(
        Object.keys(files).some((file) => file.startsWith('_gt-headers/'))
      ).toBe(false);
      expect(files._headers).toContain('/_gt/*');
      expect(files['index.html']).toContain('window.__gtR=');
      expect(files['index.html']).toContain('generaltranslation.locale=en');
      expect(files['fr/index.html']).toContain('src="/_gt/fr/');
      expect(files['fr/index.html']).toContain('window.__gtR=');
      expect(files['fr/index.html']).toContain('generaltranslation.locale=fr');
      const localized = Object.keys(files).filter(
        (file) => file.startsWith('_gt/fr/') && file.endsWith('.js')
      );
      expect(localized).toHaveLength(2);
      const english = (file: string) => file.split('/').slice(3).join('/');
      for (const file of localized) {
        const [header, ...code] = files[file].split('\n');
        const [englishHeader, ...englishCode] =
          files[english(file)].split('\n');
        expect(code).toEqual(englishCode);
        expect(header).not.toBe(englishHeader);
      }
      expect(
        files[localized.find((file) => file.includes('/Lazy-'))!].split('\n')[0]
      ).toBe(
        `const __gt=${slotsJson([
          [slots.lazyPage, 'Page différée'],
          [slots.lazySave, 'Enregistrer différé'],
        ])};`
      );
    }
  );

  it('renames user __gt bindings so unminified chunks never collide with the header', async () => {
    const { build } = await setUp();
    fs.writeFileSync(
      path.join(root, 'src/main.jsx'),
      [
        "import { T, useGT, initializeGTSPA } from 'gt-react';",
        'initializeGTSPA({});',
        'const __gt = 42;',
        'export function App(__gt) {',
        '  const t = useGT();',
        '  return <main data-v={__gt}><T>Hello</T>{t`Save`}</main>;',
        '}',
        'console.log(App, __gt);',
      ].join('\n')
    );
    const outDir = path.join(root, 'dist');
    await build({
      root,
      configFile: false,
      logLevel: 'silent',
      mode: 'production',
      esbuild: { jsx: 'automatic' },
      resolve: {
        alias: {
          'gt-react': path.join(root, 'stubs/gt-react.js'),
          'react/jsx-runtime': path.join(root, 'stubs/jsx-runtime.js'),
        },
      },
      build: { outDir, emptyOutDir: true, minify: false },
      plugins: [
        gtUnplugin.vite({ gtConfig: gtConfig(), delivery: { mode: 'splice' } }),
      ],
    });
    const files = readTree(outDir);
    const manifest = JSON.parse(files['_gt-headers/manifest.json']) as Manifest;
    const [entry] = Object.keys(manifest.chunks);
    const code = files[entry.slice(1)];
    const [header, ...rest] = code.split('\n');
    expect(header.startsWith('const __gt=')).toBe(true);
    expect(rest.join('\n')).not.toMatch(/\bconst\s+__gt\b/);
    expect(rest.join('\n')).not.toMatch(/function\s+App\(__gt\)/);
    expect(rest.join('\n')).toContain('__gt[0]');
  });

  it('ignores HTML comments like <!-- <head> --> when localizing documents', async () => {
    const { build } = await setUp();
    fs.writeFileSync(
      path.join(root, 'index.html'),
      [
        '<!doctype html>',
        '<!-- <head><script type="module" src="/assets/fake.js"></script> -->',
        '<html><head><title>App</title></head><body><script type="module" src="/src/main.jsx"></script></body></html>',
      ].join('\n')
    );
    const files = await buildApp(build, {
      mode: 'splice',
      hashStrategy: 'chunk',
    });
    const doc = files['_gt-headers/fr/index.html'];
    expect(doc).toContain(
      '<!-- <head><script type="module" src="/assets/fake.js"></script> -->'
    );
    expect(doc).toMatch(/<html><head><script type="importmap">/);
  });

  it.each([['chunk'], ['locale']] as const)(
    'changes the localized URL hash when chunk JS changes under fixed entryFileNames (%s)',
    async (hashStrategy) => {
      const { build } = await setUp();
      const buildWithFixedName = async (extra: string) => {
        fs.writeFileSync(
          path.join(root, 'src/main.jsx'),
          `${MAIN}\nconsole.log("${extra}");`
        );
        const outDir = path.join(root, 'dist');
        await build({
          root,
          configFile: false,
          logLevel: 'silent',
          mode: 'production',
          esbuild: { jsx: 'automatic' },
          resolve: {
            alias: {
              'gt-react': path.join(root, 'stubs/gt-react.js'),
              'react/jsx-runtime': path.join(root, 'stubs/jsx-runtime.js'),
            },
          },
          build: {
            outDir,
            emptyOutDir: true,
            rollupOptions: { output: { entryFileNames: 'assets/app.js' } },
          },
          plugins: [
            gtUnplugin.vite({
              gtConfig: gtConfig(),
              delivery: { mode: 'splice', hashStrategy },
            }),
          ],
        });
        const files = readTree(outDir);
        const manifest = JSON.parse(
          files['_gt-headers/manifest.json']
        ) as Manifest;
        return manifest.chunks['/assets/app.js'].locales.fr.hash;
      };
      const hashOne = await buildWithFixedName('v1');
      const hashTwo = await buildWithFixedName('v2');
      expect(hashOne).not.toBe(hashTwo);
    }
  );

  it('finalizes into build.rollupOptions.output.dir when it differs from build.outDir', async () => {
    const { build } = await setUp();
    const customOutDir = path.join(root, 'custom-out');
    await build({
      root,
      configFile: false,
      logLevel: 'silent',
      mode: 'production',
      esbuild: { jsx: 'automatic' },
      resolve: {
        alias: {
          'gt-react': path.join(root, 'stubs/gt-react.js'),
          'react/jsx-runtime': path.join(root, 'stubs/jsx-runtime.js'),
        },
      },
      build: {
        outDir: path.join(root, 'unused-dist'),
        emptyOutDir: true,
        rollupOptions: { output: { dir: customOutDir } },
      },
      plugins: [
        gtUnplugin.vite({
          gtConfig: gtConfig(),
          delivery: { mode: 'splice', emit: 'static' },
        }),
      ],
    });
    const files = readTree(customOutDir);
    expect(files['fr/index.html']).toContain('src="/_gt/fr/');
    expect(
      Object.keys(files).some((file) => file.startsWith('_gt-headers/'))
    ).toBe(false);
  });

  /** Writes `src` files and builds them with each named module in its own chunk. */
  async function buildChunks(sources: Record<string, string>) {
    const { build } = await setUp();
    for (const [file, code] of Object.entries(sources)) {
      fs.writeFileSync(path.join(root, 'src', file), code);
    }
    const names = Object.keys(sources).filter((file) => file !== 'main.jsx');
    return buildApp(
      build,
      { mode: 'splice' },
      {
        build: {
          rollupOptions: {
            output: {
              manualChunks: (id: string) =>
                names
                  .find((file) => id.endsWith(`/src/${file}`))
                  ?.replace('.jsx', ''),
            },
          },
        },
      }
    );
  }

  const CYCLE_MAIN = `import { a } from './a.jsx';
import { b } from './b.jsx';
console.log(a(), b());
`;

  it('rejects a spliced chunk in a circular static import between chunks', async () => {
    await expect(
      buildChunks({
        'main.jsx': CYCLE_MAIN,
        'a.jsx': `import { T } from 'gt-react';
import { b } from './b.jsx';
export function a() { return [<T>Hello world</T>, b]; }
`,
        'b.jsx': `import { a } from './a.jsx';
export function b() { return a(); }
`,
      })
    ).rejects.toThrow(
      /circular static import[\s\S]*assets\/a-[\w-]+\.js -> assets\/b-[\w-]+\.js -> assets\/a-[\w-]+\.js/
    );
  });

  it.each([
    [
      'a diamond of chunks',
      {
        'main.jsx': CYCLE_MAIN,
        'a.jsx': `import { T } from 'gt-react';
import { shared } from './shared.jsx';
export function a() { return [<T>Hello world</T>, shared()]; }
`,
        'b.jsx': `import { shared } from './shared.jsx';
export function b() { return shared(); }
`,
        'shared.jsx': `import { T } from 'gt-react';
export function shared() { return <T>Lazy page</T>; }
`,
      },
      ['a', 'shared'],
    ],
    [
      'a circular static import between chunks without spliced messages',
      {
        'main.jsx': `import { T } from 'gt-react';
${CYCLE_MAIN}console.log(<T>Hello world</T>);
`,
        'a.jsx': `import { b } from './b.jsx';
export function a() { return b; }
`,
        'b.jsx': `import { a } from './a.jsx';
export function b() { return a(); }
`,
      },
      ['index'],
    ],
  ])('splices %s', async (_, sources, spliced) => {
    const files = await buildChunks(sources);
    const manifest = JSON.parse(files['_gt-headers/manifest.json']) as Manifest;
    expect(
      Object.keys(manifest.chunks).map(
        (chunk) => /^\/assets\/(\w+)-/.exec(chunk)![1]
      )
    ).toEqual(spliced);
  });

  it('emits a deterministic buildId in the manifest', async () => {
    const { build } = await setUp();
    const first = JSON.parse(
      (await buildApp(build, { mode: 'splice' }))['_gt-headers/manifest.json']
    ) as Manifest;
    const second = JSON.parse(
      (await buildApp(build, { mode: 'splice' }))['_gt-headers/manifest.json']
    ) as Manifest;
    expect(first.buildId).toMatch(/^[0-9a-f]{16}$/);
    expect(second.buildId).toBe(first.buildId);
  });

  it('splices chunks that keep decorators and assert import attributes', async () => {
    const { build } = await setUp();
    fs.writeFileSync(
      path.join(root, 'src/decorated.mjs'),
      'function sealed(value) { return value; }\n@sealed export class Greeter {}\n'
    );
    fs.writeFileSync(
      path.join(root, 'src/main.jsx'),
      `import { T } from 'gt-react';
import { Greeter } from './decorated.mjs';
import data from 'external-data.json' with { type: 'json' };
console.log(<T>Hello world</T>, new Greeter(), data);
`
    );
    const files = await buildApp(
      build,
      { mode: 'splice' },
      {
        esbuild: { jsx: 'automatic', target: 'esnext' },
        build: {
          target: 'esnext',
          minify: false,
          rollupOptions: { external: ['external-data.json'] },
        },
      }
    );
    const manifest = JSON.parse(files['_gt-headers/manifest.json']) as Manifest;
    const [entry] = Object.keys(manifest.chunks);
    const code = files[entry.slice(1)];
    expect(code).toMatch(/^const __gt=\[null\];\n/);
    expect(code).toContain('@sealed');
    expect(code).toContain(`assert { type: "json" }`);
    expect(code).toContain('__gt[0]');
    expect(code).not.toContain('@gt/slot:');
  });

  it('splices chunks that keep decorator auto accessors', async () => {
    const { build } = await setUp();
    fs.writeFileSync(
      path.join(root, 'src/main.jsx'),
      `import { T } from 'gt-react';
console.log(<T>Hello world</T>);
`
    );
    const accessor = 'export class Counter { @tracked accessor value = 1; }\n';
    const files = await buildApp(
      build,
      { mode: 'splice' },
      {
        esbuild: { jsx: 'automatic', target: 'esnext' },
        build: { target: 'esnext', minify: false },
        plugins: [
          {
            name: 'rendered-auto-accessor',
            renderChunk: {
              order: 'pre',
              handler: (code: string) => `${code}${accessor}`,
            },
          },
          gtUnplugin.vite({
            gtConfig: gtConfig(),
            delivery: { mode: 'splice' },
          }),
        ],
      }
    );
    const manifest = JSON.parse(files['_gt-headers/manifest.json']) as Manifest;
    const [entry] = Object.keys(manifest.chunks);
    const code = files[entry.slice(1)];
    expect(code).toMatch(/^const __gt=\[null\];\n/);
    expect(code).toContain('__gt[0]');
    expect(code).toContain(accessor);
    expect(code).not.toContain('@gt/slot:');
  });

  it('keeps the loader of settings destructured out of an object literal', async () => {
    const { build } = await setUp();
    fs.writeFileSync(
      path.join(root, 'src/main.jsx'),
      `import { T, initializeGTSPA } from 'gt-react';
const loader = (locale) => 'loaded ' + locale;
const { loadTranslations, ...settings } = { locales: ['en', 'fr'], loadTranslations: loader };
initializeGTSPA(settings);
globalThis.loaded = loadTranslations('fr');
console.log(<T>Hello world</T>);
`
    );
    const files = await buildApp(
      build,
      { mode: 'splice' },
      { build: { minify: false, modulePreload: { polyfill: false } } }
    );
    const manifest = JSON.parse(files['_gt-headers/manifest.json']) as Manifest;
    const [entry] = Object.keys(manifest.chunks);
    expect(files[entry.slice(1)]).toContain('loadTranslations: loader');
    const global = globalThis as {
      config?: Record<string, unknown>;
      loaded?: string;
    };
    delete global.config;
    delete global.loaded;
    await import(pathToFileURL(path.join(root, 'dist', entry)).href);
    expect(global.loaded).toBe('loaded fr');
    expect(global.config).toEqual({
      _reload: undefined,
      locales: ['en', 'fr'],
      loadTranslations: undefined,
      cacheUrl: null,
    });
  });

  it('drops an unused loader from rest-destructured settings when only unrelated keys are extracted', async () => {
    const { build } = await setUp();
    fs.writeFileSync(
      path.join(root, 'src/main.jsx'),
      `import { T, initializeGTSPA } from 'gt-react';
import fr from './_gt/fr.json';
const { debug, ...settings } = { debug: true, locales: ['en', 'fr'], loadTranslations: () => fr };
initializeGTSPA(settings);
globalThis.debugFlag = debug;
console.log(<T>Hello world</T>);
`
    );
    const files = await buildApp(
      build,
      { mode: 'splice' },
      { build: { modulePreload: { polyfill: false } } }
    );
    const manifest = JSON.parse(files['_gt-headers/manifest.json']) as Manifest;
    const [entry] = Object.keys(manifest.chunks);
    expect(files[entry.slice(1)]).not.toContain('Bonjour le monde');
    const global = globalThis as {
      config?: Record<string, unknown>;
      debugFlag?: boolean;
    };
    delete global.config;
    delete global.debugFlag;
    await import(pathToFileURL(path.join(root, 'dist', entry)).href);
    expect(global.debugFlag).toBe(true);
    expect(global.config).toEqual({
      _reload: undefined,
      locales: ['en', 'fr'],
      loadTranslations: undefined,
      cacheUrl: null,
    });
  });

  it('drops the catalogs of settings only initializeGTSPA reads, and disables shared ones', async () => {
    const { build } = await setUp();
    const settings = `{ locales: ['en', 'fr'], cacheUrl: 'https://cdn', loadTranslations: (locale) => import(\`./_gt/\${locale}.json\`) }`;
    const run = async (files: Record<string, string>) => {
      const manifest = JSON.parse(
        files['_gt-headers/manifest.json']
      ) as Manifest;
      const [entry] = Object.keys(manifest.chunks);
      const config = globalThis as { config?: Record<string, unknown> };
      delete config.config;
      await import(pathToFileURL(path.join(root, 'dist', entry)).href);
      return config.config!;
    };

    fs.writeFileSync(
      path.join(root, 'src/main.jsx'),
      `import { T, initializeGTSPA } from 'gt-react';
const settings = ${settings};
initializeGTSPA(settings);
console.log(<T>Hello world</T>);
`
    );
    const local = await buildApp(build, { mode: 'splice' }, noPolyfill);
    expect(
      Object.keys(local).filter((file) => file.endsWith('.js'))
    ).toHaveLength(1);
    const localConfig = await run(local);
    expect(localConfig).toEqual({
      _reload: undefined,
      locales: ['en', 'fr'],
      loadTranslations: undefined,
      cacheUrl: null,
    });

    fs.writeFileSync(
      path.join(root, 'src/settings.js'),
      `export const settings = ${settings};\n`
    );
    fs.writeFileSync(
      path.join(root, 'src/main.jsx'),
      `import { T, initializeGTSPA } from 'gt-react';
import { settings } from './settings.js';
initializeGTSPA(settings);
console.log(<T>Hello world</T>, settings);
`
    );
    const shared = await run(
      await buildApp(build, { mode: 'splice' }, noPolyfill)
    );
    expect(shared.locales).toEqual(['en', 'fr']);
    expect(shared.loadTranslations).toBe(undefined);
    expect(shared.cacheUrl).toBe(null);
  });

  it.each([
    ['runtime', { html: { cspNonce: 'CSP_NONCE_TOKEN' } }],
    ['static', { html: { cspNonce: 'CSP_NONCE_TOKEN' } }],
    ['static', {}],
  ] as const)(
    'puts the CSP nonce on the scripts it injects, with emit %s and %o',
    async (emit, config) => {
      const { build } = await setUp();
      if (!('html' in config)) {
        fs.writeFileSync(
          path.join(root, 'index.html'),
          '<!doctype html><html><head><title>App</title><script nonce="CSP_NONCE_TOKEN">window.ready = true;</script></head><body><script type="module" src="/src/main.jsx"></script></body></html>'
        );
      }
      const files = await buildApp(
        build,
        { mode: 'splice', emit, hashStrategy: 'chunk' },
        config
      );
      const document =
        files[
          emit === 'static' ? 'fr/index.html' : '_gt-headers/fr/index.html'
        ];
      expect(document).toContain(
        '<script type="importmap" nonce="CSP_NONCE_TOKEN">'
      );
      expect(document).not.toContain('<script>');
      expect(document).not.toContain('<script type="importmap">');
      if (emit === 'static') {
        expect(document).toContain('<script nonce="CSP_NONCE_TOKEN">if(!');
        expect(files['index.html']).toContain(
          '<script nonce="CSP_NONCE_TOKEN">if(!'
        );
      }
    }
  );

  type ReloadState = { locale: string; enableI18n: boolean };

  /** Runs a static document's bootstrap script in a page at `pathname` that shares `cookies`. */
  function openStaticDocument(
    html: string,
    pathname: string,
    cookies: Map<string, string>
  ) {
    const startTag = '<script>if(!';
    const start = html.indexOf(startTag);
    const end = html.indexOf('</script>', start);
    const script = html.slice(start + '<script>'.length, end);
    const navigations: string[] = [];
    const window: { __gtR?: (state: ReloadState) => void; __gtL?: string } = {};
    const document = {
      get cookie() {
        return [...cookies]
          .map(([name, value]) => `${name}=${value}`)
          .join('; ');
      },
      set cookie(value: string) {
        const [pair] = value.split(';');
        const at = pair.indexOf('=');
        cookies.set(pair.slice(0, at), decodeURIComponent(pair.slice(at + 1)));
      },
    };
    const location = {
      pathname,
      search: '',
      hash: '',
      assign: (url: string) => navigations.push(url),
      reload: () => navigations.push('reload'),
    };
    new Function('window', 'document', 'location', script)(
      window,
      document,
      location
    );
    return {
      navigations,
      window,
      document,
      /** What gt-react's condition store does on setLocale or setEnableI18n. */
      set(name: string, value: string, state: ReloadState) {
        cookies.set(name, value);
        window.__gtR!(state);
      },
    };
  }

  it('keeps the locale while i18n is disabled with emit static, and restores it', async () => {
    const { build } = await setUp();
    const files = await buildApp(build, { mode: 'splice', emit: 'static' });
    const cookies = new Map<string, string>();

    const french = openStaticDocument(
      files['fr/index.html'],
      '/fr/index.html',
      cookies
    );
    expect(cookies.get(defaultLocaleCookieName)).toBe('fr');
    french.set(defaultEnableI18nCookieName, 'false', {
      locale: 'fr',
      enableI18n: false,
    });
    expect(french.navigations).toEqual(['/index.html']);

    const source = openStaticDocument(
      files['index.html'],
      '/index.html',
      cookies
    );
    expect(cookies.get(defaultLocaleCookieName)).toBe('fr');
    source.set(defaultLocaleCookieName, 'zh', {
      locale: 'zh',
      enableI18n: false,
    });
    expect(source.navigations).toEqual(['reload']);

    const freshTab = openStaticDocument(
      files['index.html'],
      '/index.html',
      cookies
    );
    expect(cookies.get(defaultLocaleCookieName)).toBe('zh');
    freshTab.set(defaultEnableI18nCookieName, 'true', {
      locale: 'zh',
      enableI18n: true,
    });
    expect(freshTab.navigations).toEqual(['/zh/index.html']);

    openStaticDocument(files['index.html'], '/index.html', cookies);
    expect(cookies.get(defaultLocaleCookieName)).toBe('en');
    const french2 = openStaticDocument(
      files['fr/index.html'],
      '/fr/about',
      cookies
    );
    french2.set(defaultLocaleCookieName, 'en', {
      locale: 'en',
      enableI18n: true,
    });
    expect(french2.navigations).toEqual(['/about']);
  });

  it('reads the enable-i18n cookie the build names with emit static', async () => {
    const { build } = await setUp();
    const files = await buildApp(build, {
      mode: 'splice',
      emit: 'static',
      enableI18nCookieName: 'app.i18n',
    });
    const cookies = new Map([[defaultEnableI18nCookieName, 'false']]);

    const french = openStaticDocument(
      files['fr/index.html'],
      '/fr/index.html',
      cookies
    );
    expect(cookies.get(defaultLocaleCookieName)).toBe('fr');
    french.set('app.i18n', 'false', { locale: 'fr', enableI18n: false });
    expect(french.navigations).toEqual(['/index.html']);

    const source = openStaticDocument(
      files['index.html'],
      '/index.html',
      cookies
    );
    expect(source.window.__gtL).toBe('fr');
    expect(cookies.get(defaultLocaleCookieName)).toBe('fr');
    source.set('app.i18n', 'true', { locale: 'fr', enableI18n: true });
    expect(source.navigations).toEqual(['/fr/index.html']);
  });

  type GTReactClient = {
    initializeGTSPA(config: object): Promise<void>;
    createOrUpdateBrowserConditionStore(config: object): {
      getLocale(): string;
    };
  };

  /** Opens a static document as a browser would: its bootstrap script, then its entry chunk, which calls initializeGTSPA. */
  async function bootStaticDocument(
    html: string,
    pathname: string,
    cookies: Map<string, string>
  ) {
    const page = openStaticDocument(html, pathname, cookies);
    const entry = /<script type="module"[^>]*src="\/([^"]+)"/.exec(html)![1];
    vi.stubGlobal('window', page.window);
    vi.stubGlobal('document', page.document);
    vi.stubGlobal('navigator', { languages: [] });
    const global = globalThis as { config?: Record<string, unknown> };
    delete global.config;
    await import(pathToFileURL(path.join(root, 'dist', entry)).href);
    return { ...page, config: global.config! };
  }

  /** gt-react's own initializeGTSPA and condition store, given the settings the app passed. */
  async function startGTReact(config: Record<string, unknown>) {
    const gtReact = (await import(
      pathToFileURL(
        path.join(path.dirname(GT_REACT_PACKAGE), 'dist/index.client.mjs')
      ).href
    )) as GTReactClient;
    Reflect.deleteProperty(globalThis, '__generaltranslation');
    await gtReact.initializeGTSPA(config);
    return gtReact.createOrUpdateBrowserConditionStore(config).getLocale();
  }

  const writeNamespaceApp = (options: string) =>
    fs.writeFileSync(
      path.join(root, 'src/main.jsx'),
      `import { T } from 'gt-react';
import * as gt from 'gt-react';
const settings = { defaultLocale: 'en', locales: ['en', 'fr', 'zh'], cacheUrl: 'https://cdn', loadTranslations: (locale) => import(\`./_gt/\${locale}.json\`) };
gt.initializeGTSPA({ ...settings, ${options} });
console.log(<T>Hello world</T>);
`
    );

  it.each([["locale: 'en'"], ["_getLocale: () => 'en'"]])(
    'renders and reports the locale of a static document over %s, through a namespace import',
    async (options) => {
      const { build } = await setUp();
      writeNamespaceApp(options);
      const files = await buildApp(
        build,
        { mode: 'splice', emit: 'static' },
        noPolyfill
      );
      const scripts = Object.keys(files).filter((file) => file.endsWith('.js'));
      expect(scripts).toHaveLength(3);
      for (const file of scripts) {
        expect(files[file]).not.toContain('https://cdn');
      }
      const cookies = new Map<string, string>();

      const french = await bootStaticDocument(
        files['fr/index.html'],
        '/fr/index.html',
        cookies
      );
      expect(french.window.__gtL).toBe('fr');
      expect(french.config).toMatchObject({
        defaultLocale: 'en',
        locale: 'fr',
        loadTranslations: undefined,
        cacheUrl: null,
      });
      expect(french.config._reload).toBe(french.window.__gtR);
      expect(await startGTReact(french.config)).toBe('fr');
      expect(cookies.get(defaultLocaleCookieName)).toBe('fr');

      (french.config._reload as (state: ReloadState) => void)({
        locale: 'zh',
        enableI18n: true,
      });
      expect(french.navigations).toEqual(['/zh/index.html']);
    }
  );

  it('splices a t template read off a namespace import whose initializeGTSPA loads no catalog', async () => {
    const { build } = await setUp();
    fs.writeFileSync(
      path.join(root, 'src/main.jsx'),
      `import * as gt from 'gt-react';
gt.initializeGTSPA({ defaultLocale: 'en', locales: ['en', 'fr', 'zh'], cacheUrl: 'https://cdn', loadTranslations: (locale) => import(\`./_gt/\${locale}.json\`) });
globalThis.saved = gt.t\`Save\`;
`
    );
    const files = await buildApp(
      build,
      { mode: 'splice', emit: 'static' },
      noPolyfill
    );
    const scripts = Object.entries(files).filter(([file]) =>
      file.endsWith('.js')
    );
    expect(scripts).toHaveLength(3);
    for (const [, code] of scripts) {
      expect(code).not.toContain('https://cdn');
      expect(code).not.toContain('import(');
      expect(code).not.toContain('Bonjour');
    }

    const global = globalThis as { saved?: unknown };
    delete global.saved;
    const french = await bootStaticDocument(
      files['fr/index.html'],
      '/fr/index.html',
      new Map()
    );
    expect(french.config).toMatchObject({ locale: 'fr', cacheUrl: null });
    expect(french.config).not.toHaveProperty('loadTranslations');
    expect(global.saved).toBe('Enregistrer');
  });

  it("keeps the saved locale over the app's own while i18n is disabled with emit static", async () => {
    const { build } = await setUp();
    writeNamespaceApp("locale: 'en'");
    const files = await buildApp(
      build,
      { mode: 'splice', emit: 'static' },
      noPolyfill
    );
    const cookies = new Map<string, string>();

    const french = openStaticDocument(
      files['fr/index.html'],
      '/fr/index.html',
      cookies
    );
    french.set(defaultEnableI18nCookieName, 'false', {
      locale: 'fr',
      enableI18n: false,
    });
    expect(french.navigations).toEqual(['/index.html']);

    const source = await bootStaticDocument(
      files['index.html'],
      '/index.html',
      cookies
    );
    expect(source.window.__gtL).toBe('fr');
    expect(source.config.locale).toBe('fr');
    await startGTReact(source.config);
    expect(cookies.get(defaultLocaleCookieName)).toBe('fr');

    source.set(defaultEnableI18nCookieName, 'true', {
      locale: 'fr',
      enableI18n: true,
    });
    expect(source.navigations).toEqual(['/fr/index.html']);
  });

  it.each([
    [
      'cookie',
      undefined,
      (locale: string) => ({
        pathname: '/page',
        cookies: { [defaultLocaleCookieName]: locale },
        headers: {},
      }),
    ],
    [
      'cookie',
      'app.i18n',
      (locale: string) => ({
        pathname: '/page',
        cookies: { [defaultLocaleCookieName]: locale },
        headers: {},
      }),
    ],
    [
      'path',
      undefined,
      (locale: string) => ({
        pathname: `/${locale}/page`,
        cookies: {},
        headers: {},
      }),
    ],
    [
      'header',
      undefined,
      (locale: string) => ({
        pathname: '/page',
        cookies: {},
        headers: { 'x-gt-locale': locale },
      }),
    ],
  ] as const)(
    'serves the source document while i18n is disabled, with %s routing and enable-i18n cookie %s',
    async (routing, enableI18nCookieName, requestFor) => {
      const { build } = await setUp();
      const files = await buildApp(build, {
        mode: 'splice',
        routing,
        enableI18nCookieName,
      });
      const manifest = JSON.parse(files['_gt-headers/manifest.json']) as {
        enableI18nCookieName: string;
      };
      const enableI18nCookie =
        enableI18nCookieName ?? defaultEnableI18nCookieName;
      expect(manifest.enableI18nCookieName).toBe(enableI18nCookie);
      for (const file of Object.keys(files).filter((name) =>
        name.endsWith('.html')
      )) {
        expect(files[file]).not.toContain('__gtR=');
      }
      const handler = createGTEdgeHandler({
        store: createFsAssetStore({ root: path.join(root, 'dist') }),
        documents: 'spa',
      });
      const serve = async (
        locale: string,
        enableI18n?: boolean,
        cookie = enableI18nCookie
      ) => {
        const request = requestFor(locale);
        const cookies: Record<string, string> = { ...request.cookies };
        if (enableI18n !== undefined) cookies[cookie] = String(enableI18n);
        const response = await handler.handle(
          new Request(`https://app.test${request.pathname}`, {
            headers: {
              ...request.headers,
              accept: 'text/html',
              'sec-fetch-dest': 'document',
              cookie: Object.entries(cookies)
                .map(([name, value]) => `${name}=${value}`)
                .join('; '),
            },
          })
        );
        return response!.text();
      };
      const english = files['index.html'];
      const french = files['_gt-headers/fr/index.html'];
      expect(await serve('fr')).toBe(french);
      expect(await serve('fr', false)).toBe(english);
      expect(await serve('zh', false)).toBe(english);
      expect(await serve('fr', true)).toBe(french);
      expect(await serve('zh', true)).toBe(files['_gt-headers/zh/index.html']);
      expect(
        await serve(
          'fr',
          false,
          enableI18nCookieName ? defaultEnableI18nCookieName : 'app.i18n'
        )
      ).toBe(french);
    }
  );
});
