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
import { TraceMap, originalPositionFor } from '@jridgewell/trace-mapping';
import {
  DEFAULT_LIVE_SWITCH_CALLEE,
  DEFAULT_LIVE_SWITCH_MAX_BATCH,
  DEFAULT_SLOTS_CACHE_CONTROL,
  createGTEdgeHandler,
} from 'gt-edge';
import { createFsAssetStore } from 'gt-edge/node';
import { verifyBuildOutput } from 'gt-edge/static';
import {
  defaultEnableI18nCookieName,
  defaultLocaleCookieName,
} from 'gt-i18n/internal/cookies';
import gtUnplugin from '../index';
import type { GTDeliveryConfig, GTUnpluginOptions } from '../index';
import { computeChunkId } from '../transform/splice-translations/rewriteSpliceChunk';
import { transformOf } from './transformWithPlugin';

const GT_REACT_PACKAGE = fileURLToPath(
  new URL('../../node_modules/gt-react/package.json', import.meta.url)
);

type ViteBuild = (config: Record<string, unknown>) => Promise<unknown>;
type ViteCreateBuilder = (
  config: Record<string, unknown>
) => Promise<{ buildApp(): Promise<void> }>;

/** Vite, from gt-react's install, which builds with it. */
async function loadVite(): Promise<{
  build: ViteBuild;
  createBuilder: ViteCreateBuilder;
}> {
  const vitePath = createRequire(GT_REACT_PACKAGE).resolve('vite');
  return (await import(pathToFileURL(vitePath).href)) as {
    build: ViteBuild;
    createBuilder: ViteCreateBuilder;
  };
}

async function loadViteBuild(): Promise<ViteBuild> {
  return (await loadVite()).build;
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
  { context = {}, ssr }: { context?: object; ssr?: boolean } = {}
): Promise<string> {
  const result = await (
    transformOf(plugin) as (
      this: unknown,
      code: string,
      id: string,
      options?: { ssr?: boolean }
    ) => ReturnType<ReturnType<typeof transformOf>>
  ).call(
    context,
    code,
    path.join(root, file),
    ssr === undefined ? undefined : { ssr }
  );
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

  it("makes chunks preload relative to their own URL with hashStrategy 'locale'", () => {
    type ConfigHook = (
      config: object,
      env: { command: string }
    ) =>
      | {
          experimental: {
            renderBuiltUrl: (file: string, type: object) => unknown;
          };
        }
      | undefined;
    const configOf = (hashStrategy: 'chunk' | 'locale') =>
      createPlugins({
        gtConfig: gtConfig(),
        delivery: { mode: 'splice', hashStrategy },
      })[0].vite!.config as unknown as ConfigHook;
    const user = (file: string) =>
      file.endsWith('.svg') ? 'https://cdn.example/logo.svg' : undefined;
    const { renderBuiltUrl } = configOf('locale')(
      { experimental: { renderBuiltUrl: user } },
      { command: 'build' }
    )!.experimental;

    const url = (
      type: 'asset' | 'public',
      hostType: 'js' | 'css' | 'html',
      ssr = false
    ) => ({ type, hostId: 'assets/main.js', hostType, ssr });

    expect(renderBuiltUrl('assets/lazy-abc.js', url('asset', 'js'))).toEqual({
      relative: true,
    });
    expect(renderBuiltUrl('assets/app.css', url('asset', 'js'))).toBe(
      undefined
    );
    expect(renderBuiltUrl('assets/app.js', url('asset', 'html'))).toBe(
      undefined
    );
    expect(renderBuiltUrl('assets/lazy-abc.js', url('asset', 'js', true))).toBe(
      undefined
    );
    expect(renderBuiltUrl('vendor.js', url('public', 'js'))).toBe(undefined);
    expect(renderBuiltUrl('assets/logo.svg', url('asset', 'js'))).toBe(
      'https://cdn.example/logo.svg'
    );
    expect(configOf('chunk')({}, { command: 'build' })).not.toHaveProperty(
      'experimental'
    );
    expect(configOf('locale')({}, { command: 'serve' })).toBe(undefined);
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
      `t({ $_hash: "${slots[0]}", $_tree: "@gt/slot:${slots[0]}", $_spliced: true })`
    );
    expect(code).toContain(
      `<T _spliced={() => "@gt/slot:${slots[1]}"}>Hello world</T>`
    );
    expect(code).toContain(
      `t({ $_hash: "${slots[2]}", $_tree: "@gt/slot:${slots[2]}", $_spliced: true }, { name })`
    );
    expect(code).not.toContain('_hash=');
    expect(code).not.toContain('loadTranslations');
  });

  it('passes direct _spliced strings when liveSwitch is false', async () => {
    const code = await transform(
      {
        delivery: { mode: 'splice', liveSwitch: false },
        gtConfig: gtConfig(),
      },
      `import { T } from 'gt-react';
export function App() {
  return <T>Hello world</T>;
}`
    );
    const slots = [...code.matchAll(SLOT)].map((match) => match[1]);
    expect(slots).toHaveLength(1);
    expect(code).toContain(
      `<T _spliced="@gt/slot:${slots[0]}">Hello world</T>`
    );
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
      'a module-level const',
      `import { t } from 'gt-react';\nexport const label = t\`Save\`;`,
    ],
    [
      'a namespace module-level assignment',
      `import * as gt from 'gt-react';\nglobalThis.saved = gt.t\`Save\`;`,
    ],
    [
      'a module-level IIFE',
      `import { t } from 'gt-react';\nexport const label = (() => t\`Save\`)();`,
    ],
    [
      'a static class field',
      `import { t } from 'gt-react';\nexport class Box { static label = t\`Save\`; }`,
    ],
    [
      'a locally bound function declaration called at module load',
      `import { t } from 'gt-react';\nfunction makeLabel() { return t\`Save\`; }\nexport const label = makeLabel();`,
    ],
    [
      'a locally bound arrow helper called at module load',
      `import { t } from 'gt-react';\nconst makeLabel = () => t\`Save\`;\nexport const label = makeLabel();`,
    ],
    [
      'a chained helper called at module load',
      `import { t } from 'gt-react';\nfunction inner() { return t\`Save\`; }\nfunction outer() { return inner(); }\nexport const label = outer();`,
    ],
    [
      'a helper passed to Array.prototype.map at module load',
      `import { t } from 'gt-react';\nfunction makeAction() { return { label: t\`Save\` }; }\nexport const actions = [1].map(makeAction);`,
    ],
    [
      'an inline callback passed to Array.prototype.map at module load',
      `import { t } from 'gt-react';\nexport const actions = [1].map(() => ({ label: t\`Save\` }));`,
    ],
    [
      'a helper passed to Array.from at module load',
      `import { t } from 'gt-react';\nfunction makeAction() { return t\`Save\`; }\nexport const actions = Array.from([1], makeAction);`,
    ],
    [
      'a helper called inside a flatMap callback at module load',
      `import { t } from 'gt-react';\nfunction makeAction(x) { return t\`Save\`; }\nexport const actions = [1].flatMap((x) => [makeAction(x)]);`,
    ],
    [
      'a helper mapped over a const array binding at module load',
      `import { t } from 'gt-react';\nfunction makeAction() { return t\`Save\`; }\nconst items = [1, 2];\nexport const actions = items.map(makeAction);`,
    ],
  ])(
    'rejects %s calling t when liveSwitch is enabled, and allows it when liveSwitch is false',
    async (_label, source) => {
      const rejected = transform({ ...SPLICE, gtConfig: gtConfig() }, source);
      await expect(rejected).rejects.toThrow(
        'cannot update during live locale switching'
      );
      await expect(rejected).rejects.not.toThrow('useMessages');

      const reloadCode = await transform(
        {
          delivery: { mode: 'splice', liveSwitch: false },
          gtConfig: gtConfig(),
        },
        source
      );
      expect(reloadCode).toMatch(SLOT);
    }
  );

  it('allows render-time helper calls, render-time maps, lazy sequence maps, deferred callbacks, instance fields, and getters calling t when liveSwitch is enabled', async () => {
    const code = await transform(
      { ...SPLICE, gtConfig: gtConfig() },
      `import { t } from 'gt-react';
function makeLabel() { return t\`Save\`; }
setTimeout(makeLabel, 0);
Promise.resolve().then(makeLabel);
globalThis.addEventListener?.('click', makeLabel);
export const lazySeq = Seq([1]).map(() => t\`Lazy\`);
export const lazyBound = Seq([1]).map(makeLabel);
export function App() {
  return [[1].map(makeLabel), Array.from([1], makeLabel), makeLabel()];
}
export class Box {
  label = t\`Save\`;
  get title() { return t\`Title\`; }
}`
    );
    expect([...code.matchAll(SLOT)]).toHaveLength(4);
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
      `gt.t({ $_hash: "${slots[0]}", $_tree: "@gt/slot:${slots[0]}", $_spliced: true })`
    );
    expect(code).toContain(
      `gt['t']({ $_hash: "${slots[1]}", $_tree: "@gt/slot:${slots[1]}", $_spliced: true, context: "btn" })`
    );
    expect(code).toContain(
      `t({ $_hash: "${slots[2]}", $_tree: "@gt/slot:${slots[2]}", $_spliced: true }, { count })`
    );
    expect(code).toContain('return gt.t`Save`;}');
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

  it.each([
    [
      'a server environment',
      {
        context: {
          environment: { name: 'ssr', config: { consumer: 'server' } },
        },
      },
    ],
    ['an ssr transform', { ssr: true }],
  ])(
    'writes hashes for %s, which looks translations up per request',
    async (_name, call) => {
      const code = await transform(
        { ...SPLICE, gtConfig: gtConfig(), precomputeMessages: false },
        `import { T } from 'gt-react';
export const App = () => <T>Hello</T>;`,
        'App.jsx',
        undefined,
        call
      );
      expect(code).not.toContain('@gt/slot:');
      expect(code).toMatch(/<T _hash="[0-9a-f]{16}">Hello<\/T>/);
    }
  );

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
import('./Plain.js').then((module) => console.log(module.plain));
`;
// A chunk with no message, which only hashStrategy 'locale' serves under each locale's prefix
const PLAIN = `export const plain = 'plain';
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
    'src/Plain.js': PLAIN,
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
  buildId: string | null;
  liveSwitch: {
    callee: string;
    slotsPrefix: string;
    switchPath: string;
    maxBatch: number;
    slotsCacheControl: string;
  } | null;
  chunks: Record<
    string,
    {
      id?: string;
      slots?: number;
      locales: Record<string, { hash: string; headerFile: string }>;
    }
  >;
  passthroughChunks: string[];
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
    {
      build: buildOptions,
      plugins = [],
      ...config
    }: Record<string, unknown> & { plugins?: object[] } = {}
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
      plugins: [
        ...plugins,
        gtUnplugin.vite({ gtConfig: gtConfig(), delivery }),
      ],
      ...config,
    });
    return readTree(outDir);
  }

  it.each([['chunk'], ['locale']] as const)(
    'serves each locale with gt-edge, with hashStrategy %s',
    async (hashStrategy) => {
      const { build, slots } = await setUp();
      const delivery: GTDeliveryConfig = { mode: 'splice', hashStrategy };
      const worker = {
        name: 'worker',
        generateBundle(this: { emitFile(file: object): void }) {
          this.emitFile({
            type: 'asset',
            fileName: 'assets/worker.js',
            source: 'self.onmessage = () => {};',
          });
        },
      };
      const files = await buildApp(build, delivery, { plugins: [worker] });
      expect(await buildApp(build, delivery, { plugins: [worker] })).toEqual(
        files
      );

      const manifest = JSON.parse(
        files['_gt-headers/manifest.json']
      ) as Manifest;
      expect(manifest.headerLocation).toBe('first-line');
      expect(manifest.liveSwitch).toEqual({
        callee: DEFAULT_LIVE_SWITCH_CALLEE,
        slotsPrefix: '/_gt/slots',
        switchPath: '/_gt/switch',
        maxBatch: DEFAULT_LIVE_SWITCH_MAX_BATCH,
        slotsCacheControl: DEFAULT_SLOTS_CACHE_CONTROL,
      });
      const chunks = Object.keys(manifest.chunks);
      expect(chunks).toHaveLength(2);
      for (const chunk of chunks) {
        expect(manifest.chunks[chunk].id).toMatch(/^[A-Za-z0-9_-]{16}$/);
        expect(manifest.chunks[chunk].slots).toBeGreaterThan(0);
        expect(manifest.chunks[chunk].locales.en).toBeDefined();
        expect(files[chunk.slice(1)]).toMatch(
          /^const __gt=__gtM\("[A-Za-z0-9_-]{16}","en",\[[^\n]*\]\);\n/
        );
        // The header line maps to nothing
        expect(JSON.parse(files[`${chunk.slice(1)}.map`]).mappings).toMatch(
          /^;/
        );
      }
      const [entry] = chunks.filter((chunk) => chunk.includes('/index-'));
      const [lazy] = chunks.filter((chunk) => chunk.includes('/Lazy-'));
      const plain = `/${Object.keys(files).find((file) => /^assets\/Plain-.*\.js$/.test(file))}`;
      expect(manifest.passthroughChunks).toEqual(
        hashStrategy === 'locale' ? [plain, '/assets/worker.js'] : []
      );
      // Missing in zh: the plural falls back to English, without `one`
      const headerOf = (chunk: string, locale: string) =>
        files[manifest.chunks[chunk].locales[locale].headerFile.slice(1)];
      const englishItems = [
        'You have ',
        ['count', 'plural', { one: 'one item', other: '# items' }],
      ];
      const entryId = manifest.chunks[entry].id!;
      const lazyId = manifest.chunks[lazy].id!;
      expect(manifest.chunks[entry].slots).toBe(3);
      expect(manifest.chunks[lazy].slots).toBe(2);
      expect(files[entry.slice(1)].split('\n')[0]).toBe(
        `const __gt=__gtM("${entryId}","en",${slotsJson([
          [slots.hello, null],
          [slots.save, 'Save'],
          [slots.items, englishItems],
        ])});`
      );
      expect(headerOf(entry, 'en')).toBe(
        slotsJson([
          [slots.hello, null],
          [slots.save, 'Save'],
          [slots.items, englishItems],
        ])
      );
      expect(files[entry.slice(1)]).toContain(`__gtM.i(()=>import(`);
      expect(files[entry.slice(1)]).toContain(JSON.stringify([lazyId]));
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
      const en = (chunk: string) => manifest.chunks[chunk].locales.en.hash;
      if (hashStrategy === 'locale') {
        expect(fr(entry)).toBe(fr(lazy));
        expect(en(entry)).toBe(en(lazy));
      } else {
        expect(fr(entry)).not.toBe(fr(lazy));
        expect(en(entry)).not.toBe(en(lazy));
      }
      expect(manifest.documents).toEqual({
        en: '/index.html',
        fr: '/_gt-headers/fr/index.html',
        zh: '/_gt-headers/zh/index.html',
      });
      const document = files['_gt-headers/fr/index.html'];
      expect(document).toContain(
        `<script type="module" crossorigin src="/_gt/fr/${fr(entry)}${entry}">`
      );
      expect(files['index.html']).toContain('window.__gtM=');
      expect(document).toContain('window.__gtM=');
      const importMapStart = document.indexOf(
        '<head><script type="importmap">'
      );
      if (hashStrategy === 'chunk') {
        expect(importMapStart).toBeGreaterThan(-1);
        const jsonStart =
          importMapStart + '<head><script type="importmap">'.length;
        const jsonEnd = document.indexOf('</script>', jsonStart);
        expect(JSON.parse(document.slice(jsonStart, jsonEnd))).toEqual({
          imports: {
            [`/_gt/fr/${fr(entry)}${lazy}`]: `/_gt/fr/${fr(lazy)}${lazy}`,
            // Lazy imports the entry, which stays one module
            [`/_gt/fr/${fr(lazy)}${entry}`]: `/_gt/fr/${fr(entry)}${entry}`,
            // The entry's import of an untranslated chunk loads the default locale's
            [`/_gt/fr/${fr(entry)}${plain}`]: plain,
            [entry]: `/_gt/fr/${fr(entry)}${entry}`,
            [lazy]: `/_gt/fr/${fr(lazy)}${lazy}`,
          },
        });
      } else {
        expect(importMapStart).toBe(-1);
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

  it('splices only the client environment of a build that shares the plugin across environments', async () => {
    const { slots } = await setUp();
    const { createBuilder } = await loadVite();
    const outDir = path.join(root, 'dist');
    const builder = await createBuilder({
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
      environments: {
        client: { build: { outDir: path.join(outDir, 'client') } },
        ssr: {
          build: {
            outDir: path.join(outDir, 'server'),
            ssr: path.join(root, 'src/main.jsx'),
          },
        },
      },
      builder: { sharedPlugins: true },
      plugins: [
        gtUnplugin.vite({
          gtConfig: gtConfig(),
          delivery: {
            mode: 'splice',
            hashStrategy: 'locale',
            documents: false,
          },
        }),
      ],
    });
    await builder.buildApp();
    const files = readTree(outDir);

    const manifest = JSON.parse(
      files['client/_gt-headers/manifest.json']
    ) as Manifest;
    expect(Object.keys(manifest.chunks)).toHaveLength(2);
    const verified = await verifyBuildOutput({
      distDir: path.join(outDir, 'client'),
    });
    expect(verified.issues).toEqual([]);
    const server = Object.entries(files)
      .filter(([file]) => file.startsWith('server/') && file.endsWith('.mjs'))
      .map(([, code]) => code)
      .join('\n');
    expect(server).not.toContain('@gt/slot:');
    expect(server).not.toContain('const __gt=');
    expect(server).toContain(slots.hello);
    expect(
      Object.keys(files).some((file) => file.startsWith('server/_gt-headers'))
    ).toBe(false);
  });

  it('gives each locale a new hash when only a fixed-name passthrough asset changes', async () => {
    const { build } = await setUp();
    const urlHashes = async (workerSource: string) => {
      const worker = {
        name: 'worker',
        generateBundle(this: { emitFile(file: object): void }) {
          this.emitFile({
            type: 'asset',
            fileName: 'assets/worker.js',
            source: workerSource,
          });
        },
      };
      const files = await buildApp(
        build,
        { mode: 'splice', hashStrategy: 'locale' },
        { plugins: [worker] }
      );
      const manifest = JSON.parse(
        files['_gt-headers/manifest.json']
      ) as Manifest;
      expect(manifest.passthroughChunks).toContain('/assets/worker.js');
      return Object.fromEntries(
        Object.entries(manifest.chunks).map(([chunk, { locales }]) => [
          chunk,
          Object.fromEntries(
            Object.entries(locales).map(([locale, { hash }]) => [locale, hash])
          ),
        ])
      );
    };

    const first = await urlHashes('self.onmessage = () => {};');
    expect(await urlHashes('self.onmessage = () => {};')).toEqual(first);
    const changed = await urlHashes('self.onmessage = () => 1;');
    expect(Object.keys(changed)).toEqual(Object.keys(first));
    for (const [chunk, locales] of Object.entries(changed)) {
      for (const [locale, hash] of Object.entries(locales)) {
        expect(hash).not.toBe(first[chunk][locale]);
      }
    }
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
      expect(files._headers).toContain('/_gt/fr/*');
      expect(files._headers).toContain('/_gt/slots/*');
      expect(files['index.html']).toContain('window.__gtR=');
      expect(files['index.html']).toContain('window.__gtM=');
      expect(files['index.html']).toContain('generaltranslation.locale=en');
      expect(files['fr/index.html']).toContain('src="/_gt/fr/');
      expect(files['fr/index.html']).toContain('window.__gtR=');
      expect(files['fr/index.html']).toContain('window.__gtM=');
      expect(files['fr/index.html']).toContain('generaltranslation.locale=fr');
      const localized = Object.keys(files).filter(
        (file) => file.startsWith('_gt/fr/') && file.endsWith('.js')
      );
      // With one hash per locale, the untranslated chunk is copied under the locale's prefix too
      expect(localized).toHaveLength(hashStrategy === 'locale' ? 3 : 2);
      const slotFiles = Object.keys(files).filter((file) =>
        file.startsWith('_gt/slots/')
      );
      expect(slotFiles).toHaveLength(6);
      const lazyId = computeChunkId([slots.lazyPage, slots.lazySave].sort());
      expect(files[`_gt/slots/en/${lazyId}.json`]).toBe(
        slotsJson([
          [slots.lazyPage, null],
          [slots.lazySave, 'Lazy save'],
        ])
      );
      expect(files[`_gt/slots/fr/${lazyId}.json`]).toBe(
        slotsJson([
          [slots.lazyPage, 'Page différée'],
          [slots.lazySave, 'Enregistrer différé'],
        ])
      );
      const english = (file: string) => file.split('/').slice(3).join('/');
      for (const file of localized) {
        if (file.includes('/Plain-')) {
          expect(files[file]).toBe(files[english(file)]);
          continue;
        }
        const [header, ...code] = files[file].split('\n');
        const [englishHeader, ...englishCode] =
          files[english(file)].split('\n');
        expect(code).toEqual(englishCode);
        expect(header).not.toBe(englishHeader);
      }
      expect(
        files[localized.find((file) => file.includes('/Lazy-'))!].split('\n')[0]
      ).toBe(
        `const __gt=__gtM("${lazyId}","fr",${slotsJson([
          [slots.lazyPage, 'Page différée'],
          [slots.lazySave, 'Enregistrer différé'],
        ])});`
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
    expect(code).toMatch(
      /^const __gt=__gtM\("[A-Za-z0-9_-]{16}","en",\[null\]\);\n/
    );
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
    expect(code).toMatch(
      /^const __gt=__gtM\("[A-Za-z0-9_-]{16}","en",\[null\]\);\n/
    );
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
    vi.stubGlobal('__gtM', (_id: string, _loc: string, arr: unknown[]) => arr);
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
    vi.stubGlobal('__gtM', (_id: string, _loc: string, arr: unknown[]) => arr);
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
      vi.stubGlobal(
        '__gtM',
        (_id: string, _loc: string, arr: unknown[]) => arr
      );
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
      expect(document).toContain(
        '<script nonce="CSP_NONCE_TOKEN">(function(){'
      );
      expect(files['index.html']).toContain(
        '<script nonce="CSP_NONCE_TOKEN">(function(){'
      );
    }
  );

  type ReloadState = { locale: string; enableI18n: boolean };

  /** Extracts an inline bootstrap script that begins with `prefix`. */
  function extractInlineScript(html: string, prefix: string): string {
    const startTag = `<script>${prefix}`;
    const start = html.indexOf(startTag);
    expect(start).toBeGreaterThan(-1);
    const end = html.indexOf('</script>', start);
    return html.slice(start + '<script>'.length, end);
  }

  /** Runs a static document's reload-on-switch bootstrap script in a page at `pathname` that shares `cookies`. */
  function openStaticDocument(
    html: string,
    pathname: string,
    cookies: Map<string, string>
  ) {
    const script = extractInlineScript(html, 'if(!');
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

  it('keeps the locale while i18n is disabled with emit static and liveSwitch false, and restores it', async () => {
    const { build } = await setUp();
    const files = await buildApp(build, {
      mode: 'splice',
      emit: 'static',
      liveSwitch: false,
    });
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

  it('reads the enable-i18n cookie the build names with emit static and liveSwitch false', async () => {
    const { build } = await setUp();
    const files = await buildApp(build, {
      mode: 'splice',
      emit: 'static',
      liveSwitch: false,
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
        { mode: 'splice', emit: 'static', liveSwitch: false },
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
      { mode: 'splice', emit: 'static', liveSwitch: false },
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

  it("keeps the saved locale over the app's own while i18n is disabled with emit static and liveSwitch false", async () => {
    const { build } = await setUp();
    writeNamespaceApp("locale: 'en'");
    const files = await buildApp(
      build,
      { mode: 'splice', emit: 'static', liveSwitch: false },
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
        expect(files[file]).toContain('window.__gtR=');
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

  it('opts out to reload-on-switch when liveSwitch is false', async () => {
    const { build, slots } = await setUp();
    const files = await buildApp(build, {
      mode: 'splice',
      liveSwitch: false,
    });
    const manifest = JSON.parse(files['_gt-headers/manifest.json']) as Manifest;
    expect(manifest.liveSwitch).toBe(null);
    const chunks = Object.keys(manifest.chunks);
    expect(chunks).toHaveLength(2);
    for (const chunk of chunks) {
      expect(manifest.chunks[chunk].id).toBeUndefined();
      expect(manifest.chunks[chunk].slots).toBeUndefined();
      expect(manifest.chunks[chunk].locales.en).toBeUndefined();
      expect(files[chunk.slice(1)]).toMatch(/^const __gt=\[[^\n]*\];\n/);
      expect(files[chunk.slice(1)]).not.toContain('__gtM');
    }
    expect(files['index.html']).not.toContain('__gtM');
    expect(files['index.html']).not.toContain('__gtR=');
    expect(files['_gt-headers/fr/index.html']).not.toContain('__gtM');
    expect(files['_gt-headers/fr/index.html']).not.toContain('__gtR=');
    const [lazy] = chunks.filter((chunk) => chunk.includes('/Lazy-'));
    expect(files[manifest.chunks[lazy].locales.fr.headerFile.slice(1)]).toBe(
      slotsJson([
        [slots.lazyPage, 'Page différée'],
        [slots.lazySave, 'Enregistrer différé'],
      ])
    );
    const verified = await verifyBuildOutput({
      distDir: path.join(root, 'dist'),
    });
    expect(verified.issues).toEqual([]);
  });

  it('supports a custom liveSwitch callee and renames local collisions', async () => {
    const { build } = await setUp();
    fs.writeFileSync(
      path.join(root, 'src/helper.js'),
      'const __customSlots = 7;\nexport const getValue = () => __customSlots;\n'
    );
    fs.writeFileSync(
      path.join(root, 'src/main.jsx'),
      `import { T, initializeGTSPA } from 'gt-react';
import { getValue } from './helper.js';
initializeGTSPA({});
const __customSlots = 99;
export function App() {
  return [<T>Hello world</T>, getValue(), __customSlots];
}
import('./Lazy.jsx').then((m) => console.log(m.Lazy, App));
`
    );
    const files = await buildApp(
      build,
      { mode: 'splice', liveSwitch: { callee: '__customSlots' } },
      { build: { minify: false } }
    );
    const manifest = JSON.parse(files['_gt-headers/manifest.json']) as Manifest;
    expect(manifest.liveSwitch?.callee).toBe('__customSlots');
    const chunks = Object.keys(manifest.chunks);
    const [entry] = chunks.filter((chunk) => chunk.includes('/index-'));
    const code = files[entry.slice(1)];
    const [header, ...rest] = code.split('\n');
    expect(header).toMatch(
      /^const __gt=__customSlots\("[A-Za-z0-9_-]{16}","en",\[null\]\);$/
    );
    expect(rest.join('\n')).not.toMatch(/\bconst\s+__customSlots\b/);
    expect(rest.join('\n')).toContain('__customSlots.i(()=>import(');
    expect(files['index.html']).toContain('window.__customSlots=');
    const verified = await verifyBuildOutput({
      distDir: path.join(root, 'dist'),
    });
    expect(verified.issues).toEqual([]);
  });

  it('wraps dynamic imports with transitive static chunk IDs and preserves source maps', async () => {
    const { build } = await setUp();
    fs.writeFileSync(
      path.join(root, 'src/deep.jsx'),
      `import { T } from 'gt-react';
export function Deep() {
  return <T>Lazy page</T>;
}
`
    );
    fs.writeFileSync(
      path.join(root, 'src/mid.jsx'),
      `import { Deep } from './deep.jsx';
export function Mid() {
  return Deep();
}
`
    );
    fs.writeFileSync(
      path.join(root, 'src/main.jsx'),
      `import { T, initializeGTSPA } from 'gt-react';
initializeGTSPA({});
export const loadMid = () => import('./mid.jsx');
export function afterImportMarker() {
  return <T>Hello world</T>;
}
console.log(loadMid, afterImportMarker);
`
    );
    const files = await buildApp(
      build,
      { mode: 'splice' },
      {
        build: {
          minify: false,
          sourcemap: true,
          modulePreload: { polyfill: false },
          rollupOptions: {
            output: {
              manualChunks: (id: string) =>
                id.includes('/stubs/')
                  ? 'vendor'
                  : id.endsWith('/src/deep.jsx')
                    ? 'deep'
                    : id.endsWith('/src/mid.jsx')
                      ? 'mid'
                      : undefined,
            },
          },
        },
      }
    );
    const manifest = JSON.parse(files['_gt-headers/manifest.json']) as Manifest;
    const chunks = Object.keys(manifest.chunks);
    const [entry] = chunks.filter((chunk) => chunk.includes('/index-'));
    const [deep] = chunks.filter((chunk) => chunk.includes('/deep-'));
    expect(entry).toBeDefined();
    expect(deep).toBeDefined();
    const deepId = manifest.chunks[deep].id!;
    const entryCode = files[entry.slice(1)];
    expect(entryCode).toContain(`__gtM.i(()=>import(`);
    expect(entryCode).toContain(JSON.stringify([deepId]));

    // Verify source map accuracy after the wrapped dynamic import
    const map = new TraceMap(files[`${entry.slice(1)}.map`]);
    const lines = entryCode.split('\n');
    const markerLineIdx = lines.findIndex((line) =>
      line.includes('function afterImportMarker')
    );
    expect(markerLineIdx).toBeGreaterThan(0);
    const markerCol = lines[markerLineIdx].indexOf('afterImportMarker');
    const mapped = originalPositionFor(map, {
      line: markerLineIdx + 1,
      column: markerCol,
    });
    expect(mapped.source).toContain('main.jsx');
    expect(mapped.line).toBe(4);
  });

  type LiveRuntimeHandle = {
    s(locale: string): Promise<void>;
    e(enabled: boolean): Promise<void>;
    r(state: ReloadState): Promise<void>;
    u(listener: () => void): () => void;
    v(): number;
    l(): string | undefined;
    g(): boolean | undefined;
  };

  type RegisterFn = ((
    id: string,
    locale: string,
    slots: unknown[]
  ) => unknown[]) & {
    i<T>(load: () => Promise<T>, ids: string[]): Promise<T>;
  };

  function openLiveSwitchDocument(
    html: string,
    {
      pathname = '/',
      cookies = new Map<string, string>(),
      fetchImpl,
    }: {
      pathname?: string;
      cookies?: Map<string, string>;
      fetchImpl: (url: string) => Promise<{
        ok: boolean;
        status: number;
        json(): Promise<unknown>;
      }>;
    }
  ) {
    const script = extractInlineScript(html, '(function(){');
    const navigations: string[] = [];
    const windowObj: {
      __gtM?: RegisterFn;
      __gtLive?: LiveRuntimeHandle;
      __gtR?: (state: ReloadState) => Promise<void>;
      __gtL?: string;
    } = {};
    const documentObj = {
      documentElement: { lang: 'en' },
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
    const locationObj = {
      pathname,
      search: '',
      hash: '',
      assign: (url: string) => navigations.push(url),
      reload: () => navigations.push('reload'),
    };
    new Function('window', 'document', 'location', 'fetch', script)(
      windowObj,
      documentObj,
      locationObj,
      fetchImpl
    );
    return {
      window: windowObj,
      document: documentObj,
      navigations,
    };
  }

  it('executes the emitted inline live-switch runtime across all lifecycle edge cases', async () => {
    const { build } = await setUp();
    const runtimeFiles = await buildApp(build, { mode: 'splice' });
    const manifest = JSON.parse(
      runtimeFiles['_gt-headers/manifest.json']
    ) as Manifest;
    const [entryChunk] = Object.keys(manifest.chunks).filter((c) =>
      c.includes('/index-')
    );
    const [lazyChunk] = Object.keys(manifest.chunks).filter((c) =>
      c.includes('/Lazy-')
    );
    const entryId = manifest.chunks[entryChunk].id!;
    const lazyId = manifest.chunks[lazyChunk].id!;

    const edgeHandler = createGTEdgeHandler({
      store: createFsAssetStore({ root: path.join(root, 'dist') }),
      documents: 'spa',
    });

    // 1. Initial registration, en -> fr -> en cache hit, and enableI18n toggle
    const requestedUrls: string[] = [];
    const page = openLiveSwitchDocument(runtimeFiles['index.html'], {
      fetchImpl: async (url) => {
        requestedUrls.push(url);
        const res = await edgeHandler.handle(
          new Request(`https://app.test${url}`)
        );
        if (!res) return { ok: false, status: 404, json: async () => null };
        const text = await res.text();
        return {
          ok: res.ok,
          status: res.status,
          json: async () => JSON.parse(text),
        };
      },
    });
    const __gtM = page.window.__gtM!;
    const live = page.window.__gtLive!;
    expect(live.l()).toBeUndefined();
    expect(live.g()).toBeUndefined();
    expect(live.v()).toBe(0);

    const entrySlots = __gtM(entryId, 'en', [null, 'Save', ['You have ']]);
    let notifications = 0;
    const unsub = live.u(() => {
      notifications++;
    });

    // Fast-path dynamic import on initial locale makes zero slot fetches
    const fastMod = await __gtM.i(async () => ({ ok: true }), [lazyId]);
    expect(fastMod).toEqual({ ok: true });
    expect(requestedUrls).toEqual([]);

    // Switch en -> fr via /_gt/switch
    await live.s('fr');
    expect(requestedUrls).toEqual([`/_gt/switch?locale=fr&chunks=${entryId}`]);
    expect(entrySlots).toContain('Bonjour le monde');
    expect(entrySlots).toContain('Enregistrer');
    expect(page.document.documentElement.lang).toBe('fr');
    expect(live.l()).toBe('fr');
    expect(live.v()).toBe(1);
    expect(notifications).toBe(1);
    expect(page.navigations).toEqual([]);

    // Post-switch lazy import() awaits target slots BEFORE evaluating the module so module-level t reads French immediately
    let resolveDelayedLazy!: () => void;
    const delayedLazyGate = new Promise<void>((r) => {
      resolveDelayedLazy = r;
    });
    let delayedLazyEvaluated = false;
    const delayedPage = openLiveSwitchDocument(runtimeFiles['index.html'], {
      fetchImpl: async (url) => {
        if (url.includes(lazyId) && url.includes('locale=fr')) {
          await delayedLazyGate;
        }
        const res = await edgeHandler.handle(
          new Request(`https://app.test${url}`)
        );
        const text = await res!.text();
        return {
          ok: res!.ok,
          status: res!.status,
          json: async () => JSON.parse(text),
        };
      },
    });
    delayedPage.window.__gtM!(entryId, 'en', [null, 'Save', ['You have ']]);
    await delayedPage.window.__gtLive!.s('fr');
    const pendingLazy = delayedPage.window.__gtM!.i(async () => {
      delayedLazyEvaluated = true;
      const lazySlots = delayedPage.window.__gtM!(lazyId, 'en', [
        null,
        'Lazy save',
      ]);
      // Simulate module-level const LABEL = t({ $_tree: __gt[1], $_spliced: true })
      const moduleLevelLabel = lazySlots.find((v) => typeof v === 'string');
      return { moduleLevelLabel, slots: lazySlots };
    }, [lazyId]);
    await Promise.resolve();
    expect(delayedLazyEvaluated).toBe(false);
    resolveDelayedLazy();
    const delayedMod = await pendingLazy;
    expect(delayedLazyEvaluated).toBe(true);
    expect(delayedMod.slots).toContain('Page différée');
    expect(delayedMod.slots).toContain('Enregistrer différé');
    expect(
      delayedMod.moduleLevelLabel === 'Page différée' ||
        delayedMod.moduleLevelLabel === 'Enregistrer différé'
    ).toBe(true);

    // Rapid locale switch while M.i is awaiting slots re-checks and loads the latest locale before evaluating the module
    let resolveZhLazy!: () => void;
    const zhLazyGate = new Promise<void>((r) => {
      resolveZhLazy = r;
    });
    const rapidLazyPage = openLiveSwitchDocument(runtimeFiles['index.html'], {
      fetchImpl: async (url) => {
        if (url.includes(lazyId) && url.includes('locale=zh')) {
          await zhLazyGate;
        }
        const res = await edgeHandler.handle(
          new Request(`https://app.test${url}`)
        );
        const text = await res!.text();
        return {
          ok: res!.ok,
          status: res!.status,
          json: async () => JSON.parse(text),
        };
      },
    });
    rapidLazyPage.window.__gtM!(entryId, 'en', [null, 'Save', ['You have ']]);
    await rapidLazyPage.window.__gtLive!.s('zh');
    const rapidLazyPromise = rapidLazyPage.window.__gtM!.i(async () => {
      const lazySlots = rapidLazyPage.window.__gtM!(lazyId, 'en', [
        null,
        'Lazy save',
      ]);
      return { snapshot: [...lazySlots] };
    }, [lazyId]);
    await rapidLazyPage.window.__gtLive!.s('fr');
    resolveZhLazy();
    const rapidLazyMod = await rapidLazyPromise;
    expect(rapidLazyMod.snapshot).toContain('Page différée');
    expect(rapidLazyMod.snapshot).toContain('Enregistrer différé');

    // Post-switch lazy import() pre-fetches lazyId -> zero flash
    requestedUrls.length = 0;
    const lazyMod = await __gtM.i(async () => {
      const lazySlots = __gtM(lazyId, 'en', [null, 'Lazy save']);
      return { slots: lazySlots };
    }, [lazyId]);
    const observedBeforeResolve = [...lazyMod.slots];
    expect(observedBeforeResolve).toContain('Page différée');
    expect(observedBeforeResolve).toContain('Enregistrer différé');
    expect(requestedUrls).toEqual([`/_gt/switch?locale=fr&chunks=${lazyId}`]);

    // Switch back fr -> en: zero network requests (both cached!)
    requestedUrls.length = 0;
    await live.s('en');
    expect(requestedUrls).toEqual([]);
    expect(entrySlots).toContain('Save');
    expect(lazyMod.slots).toContain('Lazy save');
    expect(page.document.documentElement.lang).toBe('en');
    expect(live.l()).toBe('en');

    // Toggle enableI18n off on fr without reload -> slots revert to defaultLocale
    await live.s('fr');
    expect(entrySlots).toContain('Enregistrer');
    await live.e(false);
    expect(live.g()).toBe(false);
    expect(live.l()).toBe('fr');
    expect(entrySlots).toContain('Save');
    expect(page.navigations).toEqual([]);
    await live.e(true);
    expect(live.g()).toBe(true);
    expect(entrySlots).toContain('Enregistrer');
    unsub();

    // 2. Rapid out-of-order switch cancellation (fr slow, zh fast -> zh wins)
    let resolveFr!: () => void;
    const frGate = new Promise<void>((r) => {
      resolveFr = r;
    });
    const racePage = openLiveSwitchDocument(runtimeFiles['index.html'], {
      fetchImpl: async (url) => {
        if (url.includes('locale=fr')) await frGate;
        const res = await edgeHandler.handle(
          new Request(`https://app.test${url}`)
        );
        const text = await res!.text();
        return {
          ok: res!.ok,
          status: res!.status,
          json: async () => JSON.parse(text),
        };
      },
    });
    const raceSlots = racePage.window.__gtM!(entryId, 'en', [
      null,
      'Save',
      ['You have '],
    ]);
    const slowFr = racePage.window.__gtLive!.s('fr');
    const fastZh = racePage.window.__gtLive!.s('zh');
    await fastZh;
    expect(raceSlots).toContain('你好世界');
    expect(racePage.window.__gtLive!.l()).toBe('zh');
    resolveFr();
    await slowFr;
    expect(raceSlots).toContain('你好世界');
    expect(racePage.window.__gtLive!.l()).toBe('zh');

    // 3. In-flight lazy chunk race: chunk registers in 'en' after user already switched to 'fr'
    let lazyNotified = 0;
    const inflightPage = openLiveSwitchDocument(runtimeFiles['index.html'], {
      fetchImpl: async (url) => {
        const res = await edgeHandler.handle(
          new Request(`https://app.test${url}`)
        );
        const text = await res!.text();
        return {
          ok: res!.ok,
          status: res!.status,
          json: async () => JSON.parse(text),
        };
      },
    });
    inflightPage.window.__gtM!(entryId, 'en', [null, 'Save', ['You have ']]);
    await inflightPage.window.__gtLive!.s('fr');
    inflightPage.window.__gtLive!.u(() => {
      lazyNotified++;
    });
    const lateLazySlots = inflightPage.window.__gtM!(lazyId, 'en', [
      null,
      'Lazy save',
    ]);
    await vi.waitFor(() => {
      expect(lateLazySlots).toContain('Page différée');
    });
    expect(lazyNotified).toBe(1);

    // 4. 404 deploy-skew fallback reloads cleanly; length mismatch reloads cleanly
    const skewPage = openLiveSwitchDocument(runtimeFiles['index.html'], {
      fetchImpl: async () => ({
        ok: false,
        status: 404,
        json: async () => null,
      }),
    });
    skewPage.window.__gtM!(entryId, 'en', [null, 'Save', ['You have ']]);
    await skewPage.window.__gtLive!.s('fr');
    expect(skewPage.navigations).toEqual(['reload']);

    const mismatchPage = openLiveSwitchDocument(runtimeFiles['index.html'], {
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ locale: 'fr', slots: { [entryId]: ['wrong'] } }),
      }),
    });
    const mismatchSlots = mismatchPage.window.__gtM!(entryId, 'en', [
      null,
      'Save',
      ['You have '],
    ]);
    await mismatchPage.window.__gtLive!.s('fr');
    expect(mismatchPage.navigations).toEqual(['reload']);
    expect(mismatchSlots).toEqual([null, 'Save', ['You have ']]);

    // 5. /_gt/switch 404 falls back to /_gt/slots/<locale>/<id>.json
    const fallbackUrls: string[] = [];
    const slotFallbackPage = openLiveSwitchDocument(
      runtimeFiles['index.html'],
      {
        fetchImpl: async (url) => {
          fallbackUrls.push(url);
          if (url.startsWith('/_gt/switch')) {
            return { ok: false, status: 404, json: async () => null };
          }
          const res = await edgeHandler.handle(
            new Request(`https://app.test${url}`)
          );
          const text = await res!.text();
          return {
            ok: res!.ok,
            status: res!.status,
            json: async () => JSON.parse(text),
          };
        },
      }
    );
    const fbSlots = slotFallbackPage.window.__gtM!(entryId, 'en', [
      null,
      'Save',
      ['You have '],
    ]);
    await slotFallbackPage.window.__gtLive!.s('fr');
    expect(fallbackUrls).toEqual([
      `/_gt/switch?locale=fr&chunks=${entryId}`,
      `/_gt/slots/fr/${entryId}.json`,
    ]);
    expect(fbSlots).toContain('Bonjour le monde');
    expect(slotFallbackPage.navigations).toEqual([]);

    // 6. Static emit mode fetches /_gt/slots/<locale>/<id>.json directly without /_gt/switch or reload
    const staticFiles = await buildApp(build, {
      mode: 'splice',
      emit: 'static',
    });
    const staticUrls: string[] = [];
    const staticPage = openLiveSwitchDocument(staticFiles['index.html'], {
      pathname: '/index.html',
      fetchImpl: async (url) => {
        staticUrls.push(url);
        const rel = url.slice(1);
        const text = staticFiles[rel];
        if (!text) return { ok: false, status: 404, json: async () => null };
        return { ok: true, status: 200, json: async () => JSON.parse(text) };
      },
    });
    const staticSlots = staticPage.window.__gtM!(entryId, 'en', [
      null,
      'Save',
      ['You have '],
    ]);
    await staticPage.window.__gtR!({ locale: 'fr', enableI18n: true });
    expect(staticUrls).toEqual([`/_gt/slots/fr/${entryId}.json`]);
    expect(staticSlots).toContain('Bonjour le monde');
    expect(staticPage.navigations).toEqual([]);

    // 7. M.i rejects without executing load() when slot fetch fails for the active locale
    let failedLazyCalled = false;
    const failedLazyPage = openLiveSwitchDocument(runtimeFiles['index.html'], {
      fetchImpl: async (url) => {
        if (url.includes(lazyId)) {
          return { ok: false, status: 500, json: async () => null };
        }
        const res = await edgeHandler.handle(
          new Request(`https://app.test${url}`)
        );
        const text = await res!.text();
        return {
          ok: res!.ok,
          status: res!.status,
          json: async () => JSON.parse(text),
        };
      },
    });
    failedLazyPage.window.__gtM!(entryId, 'en', [null, 'Save', ['You have ']]);
    await failedLazyPage.window.__gtLive!.s('fr');
    await expect(
      failedLazyPage.window.__gtM!.i(async () => {
        failedLazyCalled = true;
        return { ok: true };
      }, [lazyId])
    ).rejects.toThrow();
    expect(failedLazyCalled).toBe(false);
  });

  it('injects the live-switch bootstrap into every HTML entry when documents is false and emits a guarded bootstrap module for JS-only builds', async () => {
    const { build } = await setUp();
    fs.writeFileSync(
      path.join(root, 'admin.html'),
      `<!doctype html><html><head><title>Admin</title></head><body><script type="module" src="/src/main.jsx"></script></body></html>`
    );
    const multiFiles = await buildApp(
      build,
      { mode: 'splice', documents: false },
      {
        build: {
          minify: false,
          modulePreload: { polyfill: false },
          rollupOptions: {
            input: {
              main: path.join(root, 'index.html'),
              admin: path.join(root, 'admin.html'),
            },
          },
        },
      }
    );
    const multiManifest = JSON.parse(
      multiFiles['_gt-headers/manifest.json']
    ) as Manifest;
    expect(multiManifest.documents).toEqual({});
    expect(multiFiles['_gt-headers/fr/index.html']).toBeUndefined();
    expect(multiFiles['index.html']).toContain('window.__gtM=');
    expect(multiFiles['index.html']).toContain('window.__gtLive={');
    expect(multiFiles['admin.html']).toContain('window.__gtM=');
    expect(multiFiles['admin.html']).toContain('window.__gtLive={');

    // JS-only build (no .html assets in bundle) emits a guarded bootstrap module imported by translated chunks
    const jsOnlyFiles = await buildApp(
      build,
      { mode: 'splice', documents: false },
      {
        build: {
          minify: false,
          modulePreload: { polyfill: false },
          rollupOptions: {
            input: path.join(root, 'src/main.jsx'),
          },
        },
      }
    );
    const jsOnlyManifest = JSON.parse(
      jsOnlyFiles['_gt-headers/manifest.json']
    ) as Manifest;
    expect(jsOnlyManifest.documents).toEqual({});
    const bootstrapAsset = Object.keys(jsOnlyFiles).find((file) =>
      /(?:^|\/)gt-live-switch-[A-Za-z0-9_-]+\.js$/.test(file)
    );
    expect(bootstrapAsset).toBeDefined();
    const bootstrapCode = jsOnlyFiles[bootstrapAsset!];
    expect(bootstrapCode).toContain(
      'if(typeof window!=="undefined"&&!window.__gtLive)'
    );
    for (const chunkPath of Object.keys(jsOnlyManifest.chunks)) {
      const chunkCode = jsOnlyFiles[chunkPath.slice(1)];
      const [line1, line2] = chunkCode.split('\n');
      expect(line1).toMatch(/^const __gt=__gtM\(/);
      expect(line2).toBe(`import"/${bootstrapAsset!}";`);
      const frHash = jsOnlyManifest.chunks[chunkPath].locales.fr.hash;
      const edgeHandler = createGTEdgeHandler({
        store: createFsAssetStore({ root: path.join(root, 'dist') }),
        documents: false,
      });
      const localizedRes = await edgeHandler.handle(
        new Request(`https://app.example/_gt/fr/${frHash}${chunkPath}`)
      );
      expect(localizedRes?.status).toBe(200);
      const localizedCode = await localizedRes!.text();
      expect(localizedCode.split('\n')[1]).toBe(`import"/${bootstrapAsset!}";`);
    }

    // Running the guarded bootstrap defines __gtM/__gtLive on an external HTML shell,
    // and is a no-op when SSR already installed window.__gtLive.
    const externalWindow: { __gtM?: RegisterFn; __gtLive?: LiveRuntimeHandle } =
      {};
    const externalDoc = { documentElement: { lang: 'en' }, cookie: '' };
    new Function('window', 'document', 'location', 'fetch', bootstrapCode)(
      externalWindow,
      externalDoc,
      {
        pathname: '/',
        search: '',
        hash: '',
        assign: () => {},
        reload: () => {},
      },
      async () => ({ ok: false, status: 404, json: async () => [] })
    );
    expect(typeof externalWindow.__gtM).toBe('function');
    expect(typeof externalWindow.__gtLive?.s).toBe('function');

    const existingLive = { sentinel: true };
    const ssrWindow: { __gtM?: unknown; __gtLive: unknown } = {
      __gtLive: existingLive,
    };
    new Function('window', 'document', 'location', 'fetch', bootstrapCode)(
      ssrWindow,
      externalDoc,
      {
        pathname: '/',
        search: '',
        hash: '',
        assign: () => {},
        reload: () => {},
      },
      async () => ({ ok: false, status: 404, json: async () => [] })
    );
    expect(ssrWindow.__gtLive).toBe(existingLive);
    expect(ssrWindow.__gtM).toBeUndefined();
  });

  it('preserves a saved locale cookie and loads static slots on startup for emit: static with documents: false, while keeping per-locale static HTML authoritative', async () => {
    const { build } = await setUp();
    const sharedStaticFiles = await buildApp(build, {
      mode: 'splice',
      emit: 'static',
      documents: false,
    });
    const slotsFiles = Object.keys(sharedStaticFiles).filter((file) =>
      file.startsWith('_gt/slots/fr/')
    );
    expect(slotsFiles.length).toBeGreaterThan(0);

    const cookies = new Map<string, string>([[defaultLocaleCookieName, 'fr']]);
    const fetched: string[] = [];
    const page = openLiveSwitchDocument(sharedStaticFiles['index.html'], {
      pathname: '/',
      cookies,
      fetchImpl: async (url) => {
        fetched.push(url);
        const rel = url.replace(/^\//, '');
        const body = sharedStaticFiles[rel];
        if (!body) return { ok: false, status: 404, json: async () => [] };
        return { ok: true, status: 200, json: async () => JSON.parse(body) };
      },
    });
    expect(cookies.get(defaultLocaleCookieName)).toBe('fr');
    expect(page.window.__gtL).toBe('fr');
    expect(page.document.documentElement.lang).toBe('fr');

    // Without a saved cookie, shared startup does not force window.__gtL
    const freshPage = openLiveSwitchDocument(sharedStaticFiles['index.html'], {
      pathname: '/',
      cookies: new Map<string, string>(),
      fetchImpl: async () => ({ ok: false, status: 404, json: async () => [] }),
    });
    expect(freshPage.window.__gtL).toBeUndefined();

    const entryChunkFile = Object.keys(sharedStaticFiles).find(
      (file) =>
        file.startsWith('assets/index-') &&
        file.endsWith('.js') &&
        sharedStaticFiles[file].includes('__gtM(')
    );
    expect(entryChunkFile).toBeDefined();
    const idMatch = sharedStaticFiles[entryChunkFile!].match(
      /^const __gt=__gtM\("([^"]+)","en",(\[[^\n]*\])\);/
    );
    expect(idMatch).not.toBeNull();
    const entryId = idMatch![1];
    const initialSlots = JSON.parse(idMatch![2]) as unknown[];
    const notified = vi.fn();
    page.window.__gtLive!.u(notified);
    const liveSlots = page.window.__gtM!(entryId, 'en', initialSlots);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetched).toContain(`/_gt/slots/fr/${entryId}.json`);
    expect(liveSlots).toContain('Enregistrer');
    expect(notified).toHaveBeenCalledTimes(1);

    // Per-locale static HTML (documents: 'spa') keeps the document's explicit locale authoritative
    const spaStaticFiles = await buildApp(build, {
      mode: 'splice',
      emit: 'static',
      documents: 'spa',
    });
    const spaCookies = new Map<string, string>([
      [defaultLocaleCookieName, 'fr'],
    ]);
    const englishSpa = openLiveSwitchDocument(spaStaticFiles['index.html'], {
      pathname: '/',
      cookies: spaCookies,
      fetchImpl: async () => ({ ok: false, status: 404, json: async () => [] }),
    });
    expect(spaCookies.get(defaultLocaleCookieName)).toBe('en');
    expect(englishSpa.window.__gtL).toBe('en');
  });
});
