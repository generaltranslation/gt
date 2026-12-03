import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashSource } from 'generaltranslation/id';
import {
  createGTEdgeHandler,
  manifestFromStore,
  MemoryAssetStore,
} from 'gt-edge';
import gtUnplugin from '../index';
import type { GTConfig, GTSpliceDeliveryOptions } from '../config/pluginConfig';
import {
  hydrateSpliceDefaults,
  resolveSpliceConfig,
} from '../transform/splice-translations/resolveSpliceConfig';
import {
  computeChunkId,
  formatSpliceHeader,
  replaceSlotPlaceholders,
} from '../transform/splice-translations/rewriteSpliceChunk';
import { createSlotPlaceholder } from '../transform/splice-translations/slotPlaceholders';
import {
  emitSpliceBundle,
  renderLiveSwitchScript,
  type SpliceBundle,
} from '../transform/splice-translations/emitSpliceBundle';

const tempDirs: string[] = [];

function makeTempProject(files: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-splice-test-'));
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return dir;
}

function makeGTConfig(output: string, locales = ['en', 'fr']): GTConfig {
  return {
    defaultLocale: 'en',
    locales,
    files: { gt: { output } },
  };
}

function runTransform(
  code: string,
  options: {
    delivery?: 'splice' | GTSpliceDeliveryOptions;
    gtConfig?: GTConfig;
    filename?: string;
    nodeEnv?: string;
    ssr?: boolean;
  } = {}
) {
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = options.nodeEnv ?? 'production';
  try {
    const plugin = gtUnplugin.vite({
      delivery: options.delivery ?? 'splice',
      gtConfig: options.gtConfig ?? makeGTConfig('src/_gt/[locale].json'),
      logLevel: 'silent',
    });
    const raw = Array.isArray(plugin) ? plugin[0] : plugin;
    const transform =
      typeof raw.transform === 'function'
        ? raw.transform
        : (raw.transform as { handler: (...args: unknown[]) => unknown })
            .handler;
    return transform.call(
      {},
      code,
      options.filename ?? '/app/src/App.tsx',
      options.ssr ? { ssr: true } : undefined
    ) as { code: string } | null;
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('resolveSpliceConfig & hydrateSpliceDefaults', () => {
  const validConfig = makeGTConfig('src/_gt/[locale].json', ['en', 'fr', 'zh']);

  it('resolves defaults and custom options for Vite', async () => {
    const resolved = resolveSpliceConfig(
      validConfig,
      {
        mode: 'splice',
        chunkPrefix: '/_i18n',
        headersPrefix: '/_i18n/headers',
        cookieName: 'app_loc',
        enableI18nCookieName: 'app_i18n',
        cspNonce: 'nonce-123',
      },
      { framework: 'vite', compileTimeHash: true }
    );
    expect('error' in resolved).toBe(false);
    if ('error' in resolved) return;
    const edge = await hydrateSpliceDefaults(resolved);
    expect(edge).toEqual({
      chunkPrefix: '/_i18n',
      headersPrefix: '/_i18n/headers',
      headerDeclaration: 'const __gt=',
      callee: '__gtM',
      switchPath: '/_i18n/switch',
      maxBatch: 64,
    });
    expect(resolved.cookieName).toBe('app_loc');
    expect(resolved.enableI18nCookieName).toBe('app_i18n');
    expect(resolved.cspNonce).toBe('nonce-123');
    expect(resolved.targetLocales).toEqual(['fr', 'zh']);
  });

  it('rejects non-Vite frameworks, compileTimeHash: false, missing output, missing locales, and bad locale tokens', async () => {
    expect(
      resolveSpliceConfig(
        validConfig,
        { mode: 'splice' },
        { framework: 'webpack', compileTimeHash: true }
      )
    ).toHaveProperty('error');
    expect(
      resolveSpliceConfig(
        validConfig,
        { mode: 'splice' },
        { framework: 'vite', compileTimeHash: false }
      )
    ).toHaveProperty('error');
    expect(
      resolveSpliceConfig(
        { defaultLocale: 'en', locales: ['en', 'fr'] },
        { mode: 'splice' },
        { framework: 'vite', compileTimeHash: true }
      )
    ).toHaveProperty('error');
    expect(
      resolveSpliceConfig(
        makeGTConfig('src/_gt/[locale].json', ['en']),
        { mode: 'splice' },
        { framework: 'vite', compileTimeHash: true }
      )
    ).toHaveProperty('error');

    const badLocale = resolveSpliceConfig(
      makeGTConfig('src/_gt/[locale].json', ['en', 'bad/locale']),
      { mode: 'splice' },
      { framework: 'vite', compileTimeHash: true }
    );
    expect('error' in badLocale).toBe(false);
    if (!('error' in badLocale)) {
      await expect(hydrateSpliceDefaults(badLocale)).rejects.toThrow(
        'cannot be part of a URL'
      );
    }
  });

  it('rejects conflicting delivery and experimentalSplitTranslations in buildStart', async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const plugin = gtUnplugin.vite({
        delivery: 'splice',
        experimentalSplitTranslations: { enabled: true },
        gtConfig: validConfig,
        logLevel: 'silent',
      });
      const raw = Array.isArray(plugin) ? plugin[0] : plugin;
      const buildStart = raw.buildStart as () => void;
      expect(() => buildStart()).toThrow(
        'Both delivery and experimentalSplitTranslations are set'
      );
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});

describe('splice module transform', () => {
  it('transforms <T> into lazy _spliced getters and static t templates into spliced precomputed calls', () => {
    const res = runTransform(`
      import { T, t } from 'gt-react';
      export function App() {
        const label = t\`Save changes\`;
        return <T><p>Hello world</p></T>;
      }
    `);
    expect(res?.code).toContain('_spliced={() => "@gt/slot:');
    expect(res?.code).toContain('$_spliced: true');
    expect(res?.code).toContain('$_tree: "@gt/slot:');
    expect(res?.code).toContain('$_hash:');
  });

  it('strips loadTranslations from initializeGTSPA and renames __gt / __gtM collisions', () => {
    const res = runTransform(`
      import { initializeGTSPA } from 'gt-react';
      const __gt = 'user-var';
      const __gtM = 'user-helper';
      const cfg = {
        locales: ['en', 'fr'],
        loadTranslations: (l) => import(\`./_gt/\${l}.json\`),
      };
      initializeGTSPA(cfg);
      export const out = [__gt, __gtM];
    `);
    expect(res?.code).not.toContain('import(');
    expect(res?.code).toContain('loadTranslations: undefined');
    expect(res?.code).toContain('cacheUrl: null');
    expect(res?.code).toContain('window.__gtR');
    expect(res?.code).toContain('window.__gtL');
    expect(res?.code).not.toMatch(/\bconst __gt\b/);
    expect(res?.code).not.toMatch(/\bconst __gtM\b/);
  });

  it('rejects eager module-load t calls while allowing lazy wrappers and render-time functions', () => {
    const eagerCases = [
      `import { t } from 'gt-react'; export const label = t\`Direct\`;`,
      `import { t } from 'gt-react'; export const label = (() => t\`IIFE\`)();`,
      `import { t } from 'gt-react'; const helper = () => t\`Helper\`; export const label = helper();`,
      `import { t } from 'gt-react'; export const items = [1, 2].map(() => t\`Array map\`);`,
      `import { t } from 'gt-react'; const keys = Object.keys({ a: 1 }); export const labels = keys.map(() => t\`Object keys\`);`,
      `import { t } from 'gt-react'; export const labels = Array.from([1], () => t\`Array from\`);`,
    ];
    for (const source of eagerCases) {
      expect(() => runTransform(source)).toThrow(
        'A module-level t`...` call cannot update during live locale switching'
      );
    }

    const lazyCases = [
      `import { t } from 'gt-react'; export function Comp() { return t\`Render\`; }`,
      `import { t } from 'gt-react'; export const lazy = Seq([1]).map(() => t\`Lazy seq\`);`,
      `import { t } from 'gt-react'; export class Box { label = () => t\`Instance\`; }`,
    ];
    for (const source of lazyCases) {
      expect(() => runTransform(source)).not.toThrow();
    }
  });

  it('leaves SSR transforms unspliced', () => {
    const res = runTransform(
      `import { T } from 'gt-react'; export function App() { return <T>Hi</T>; }`,
      { ssr: true }
    );
    expect(res?.code).not.toContain('_spliced');
    expect(res?.code).toContain('_hash');
  });
});

describe('replaceSlotPlaceholders & formatSpliceHeader', () => {
  it('replaces placeholders with padded __gt[k] preserving offsets and emits 2-arg __gtM header', async () => {
    const hA = 'aaaaaaaaaaaaaaaa';
    const hB = 'bbbbbbbbbbbbbbbb';
    const state = resolveSpliceConfig(
      makeGTConfig('src/_gt/[locale].json'),
      { mode: 'splice' },
      { framework: 'vite', compileTimeHash: true }
    );
    if ('error' in state) throw new Error(state.error);
    await hydrateSpliceDefaults(state);
    state.slots.set(hA, { hash: hA, kind: 'tree', defaultValue: 'Alpha' });
    state.slots.set(hB, { hash: hB, kind: 'jsx', defaultValue: null });

    const pA = createSlotPlaceholder(hA);
    const pB = createSlotPlaceholder(hB);
    const input = [
      `const obj = { "${pA}": 1 };`,
      `// "${pA}"`,
      `const a = "${pB}", b = \`${pA}\`, c = "${pB}";`,
    ].join('\n');

    const rewritten = replaceSlotPlaceholders(input, 'assets/app.js', state);
    expect(rewritten).not.toBeNull();
    // Object key and comment must stay untouched; template + string values become __gt[0] / __gt[1]
    expect(rewritten!.code).toContain(`"${pA}": 1`);
    expect(rewritten!.code).toContain(`// "${pA}"`);
    expect(rewritten!.code).toContain('__gt[1]');
    expect(rewritten!.code).toContain('__gt[0]');
    expect(rewritten!.code.length).toBe(input.length);

    const expectedId = computeChunkId([hA, hB]);
    expect(formatSpliceHeader(state, [hA, hB])).toBe(
      `const __gt=__gtM("${expectedId}",["Alpha",null]);\n`
    );
  });
});

describe('emitSpliceBundle + gt-edge integration', () => {
  it('emits headers, localized HTML, importmap, manifest, wraps dynamic imports, and serves via gt-edge', async () => {
    const hTitle = hashSource({ source: 'Hello', dataFormat: 'MESSAGE_TREE' });
    const hLazy = hashSource({
      source: 'Lazy note',
      dataFormat: 'MESSAGE_TREE',
    });
    const hBroken = hashSource({
      source: ['Hi ', ['name']],
      dataFormat: 'MESSAGE_TREE',
    });

    const dir = makeTempProject({
      '_gt/fr.json': JSON.stringify({
        [hTitle]: 'Bonjour',
        [hLazy]: 'Note paresseuse',
        [hBroken]: ['Salut ', ['wrongVar']],
      }),
    });

    const state = resolveSpliceConfig(
      makeGTConfig(path.join(dir, '_gt/[locale].json'), ['en', 'fr', 'es']),
      { mode: 'splice', cspNonce: 'csp-xyz' },
      { framework: 'vite', compileTimeHash: true }
    );
    if ('error' in state) throw new Error(state.error);
    await hydrateSpliceDefaults(state);
    state.slots.set(hTitle, {
      hash: hTitle,
      kind: 'tree',
      defaultValue: 'Hello',
    });
    state.slots.set(hLazy, {
      hash: hLazy,
      kind: 'tree',
      defaultValue: 'Lazy note',
    });
    state.slots.set(hBroken, {
      hash: hBroken,
      kind: 'tree',
      defaultValue: ['Hi ', ['name']],
    });

    const entryCode = `export const title = __gt[0]; export const load = () => import("./lazy.js");`;
    const lazyCode = `export const note = [__gt[0], __gt[1]];`;
    state.chunkSlots.set('assets/entry.js', [hTitle]);
    state.chunkSlots.set('assets/lazy.js', [hBroken, hLazy].sort());

    const bundle: SpliceBundle = {
      'assets/entry.js': {
        type: 'chunk',
        fileName: 'assets/entry.js',
        code: entryCode,
        imports: [],
        dynamicImports: ['assets/lazy.js'],
      } as unknown as SpliceBundle[string],
      'assets/lazy.js': {
        type: 'chunk',
        fileName: 'assets/lazy.js',
        code: lazyCode,
        imports: [],
        dynamicImports: [],
      } as unknown as SpliceBundle[string],
      'index.html': {
        type: 'asset',
        fileName: 'index.html',
        source:
          '<!doctype html><html><head><link rel="modulepreload" href="/assets/lazy.js"><script type="module" src="/assets/entry.js"></script></head><body></body></html>',
      },
    };

    const emitted: Record<string, string> = {};
    const result = await emitSpliceBundle(
      {
        emitFile: ({ fileName, source }) => {
          emitted[fileName] = source;
        },
      },
      bundle,
      state,
      { base: '/' }
    );

    expect(result.missingLocales).toEqual(['es']);
    expect(result.invalidTranslations).toHaveLength(1);
    expect(result.invalidTranslations[0]).toContain(`fr: ${hBroken}`);

    const entryOut = (bundle['assets/entry.js'] as unknown as { code: string })
      .code;
    const lazyId = computeChunkId([hBroken, hLazy].sort());
    expect(entryOut).toContain(
      `const __gt=__gtM("${computeChunkId([hTitle])}",["Hello"]);\n`
    );
    expect(entryOut).toContain(
      `__gtM.i(()=>import("./lazy.js"),["${lazyId}"])`
    );

    const frHtml = emitted['_gt/headers/fr/index.html'];
    expect(frHtml).toContain('<script type="importmap" nonce="csp-xyz">');
    expect(frHtml).toContain('<script nonce="csp-xyz">(function(){');
    expect(frHtml).toContain('/_gt/fr/');

    // Feed emitted assets straight into PR #3116's gt-edge handler!
    const assets: Record<string, string> = {
      '/assets/entry.js': entryOut,
      '/assets/lazy.js': (
        bundle['assets/lazy.js'] as unknown as { code: string }
      ).code,
      '/index.html': (bundle['index.html'] as { source: string }).source,
    };
    for (const [fileName, source] of Object.entries(emitted)) {
      assets[`/${fileName}`] = source;
    }
    const store = new MemoryAssetStore(assets);
    const manifest = await manifestFromStore(store);
    const edge = createGTEdgeHandler({ manifest, store });

    // Private headers blocked with 404
    const blocked = await edge.handle(
      new Request('https://app.example/_gt/headers/manifest.json')
    );
    expect(blocked?.status).toBe(404);

    // Localized document served for fr cookie
    const frDoc = await edge.handle(
      new Request('https://app.example/', {
        headers: { cookie: `${manifest.cookieName}=fr`, accept: 'text/html' },
      })
    );
    expect(frDoc?.status).toBe(200);
    expect(await frDoc?.text()).toContain('/_gt/fr/');

    // Localized chunk spliced on the fly
    const frHash = manifest.chunks['/assets/entry.js'].locales.fr.hash;
    const frChunk = await edge.handle(
      new Request(`https://app.example/_gt/fr/${frHash}/assets/entry.js`)
    );
    expect(frChunk?.status).toBe(200);
    expect(await frChunk?.text()).toContain(
      `const __gt=__gtM("${computeChunkId([hTitle])}",["Bonjour"]);`
    );

    // /_gt/switch returns { chunks: { [id]: [...] } } with $f fallback on broken translation
    const swRes = await edge.handle(
      new Request(`https://app.example/_gt/switch?locale=fr&chunks=${lazyId}`)
    );
    expect(swRes?.status).toBe(200);
    const swJson = (await swRes?.json()) as {
      chunks: Record<string, unknown[]>;
    };
    const sorted = [hBroken, hLazy].sort();
    expect(swJson.chunks[lazyId][sorted.indexOf(hLazy)]).toBe(
      'Note paresseuse'
    );
    expect(swJson.chunks[lazyId][sorted.indexOf(hBroken)]).toEqual({
      $f: ['Hi ', ['name']],
    });
  });

  it('rejects circular static imports involving translated chunks', async () => {
    const dir = makeTempProject({ '_gt/fr.json': '{}' });
    const state = resolveSpliceConfig(
      makeGTConfig(path.join(dir, '_gt/[locale].json')),
      { mode: 'splice' },
      { framework: 'vite', compileTimeHash: true }
    );
    if ('error' in state) throw new Error(state.error);
    await hydrateSpliceDefaults(state);
    const hash = '1111111111111111';
    state.slots.set(hash, { hash, kind: 'tree', defaultValue: 'Hi' });
    state.chunkSlots.set('assets/a.js', [hash]);

    const bundle: SpliceBundle = {
      'assets/a.js': {
        type: 'chunk',
        fileName: 'assets/a.js',
        code: 'export const x = __gt[0];',
        imports: ['assets/b.js'],
      } as unknown as SpliceBundle[string],
      'assets/b.js': {
        type: 'chunk',
        fileName: 'assets/b.js',
        code: 'export const y = 1;',
        imports: ['assets/a.js'],
      } as unknown as SpliceBundle[string],
    };

    await expect(
      emitSpliceBundle({ emitFile: () => {} }, bundle, state, { base: '/' })
    ).rejects.toThrow('circular static import');
  });
});

describe('renderLiveSwitchScript runtime', () => {
  function bootRuntime(
    fetchImpl: (
      url: string
    ) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>,
    overrides: Partial<Parameters<typeof renderLiveSwitchScript>[0]> = {},
    cookie = ''
  ) {
    const reload = vi.fn();
    const docEl = { lang: overrides.locale ?? 'en' };
    const sandbox: Record<string, unknown> = {
      window: {} as Record<string, unknown>,
      document: { cookie, documentElement: docEl },
      location: { reload },
      fetch: vi.fn(fetchImpl),
      Set,
      Promise,
      Array,
      Object,
      Error,
      encodeURIComponent,
      decodeURIComponent,
    };
    sandbox.window = sandbox;
    const script = renderLiveSwitchScript({
      locale: 'en',
      defaultLocale: 'en',
      cookieName: 'gt_locale',
      enableI18nCookieName: 'gt_enable_i18n',
      callee: '__gtM',
      switchPath: '/_gt/switch',
      maxBatch: 64,
      ...overrides,
    });
    vm.runInNewContext(script, sandbox);
    return {
      win: sandbox as {
        __gtM: ((id: string, ar: unknown[]) => unknown[]) & {
          i: (ld: () => Promise<unknown>, ids: string[]) => Promise<unknown>;
        };
        __gtLive: {
          s: (l: string) => Promise<void>;
          e: (b: boolean) => Promise<void>;
          r: (s: { locale: string; enableI18n: boolean }) => Promise<void>;
          u: (f: () => void) => () => void;
          v: () => number;
          c: () => string;
        };
        __gtL?: string;
      },
      fetchMock: sandbox.fetch as ReturnType<typeof vi.fn>,
      reload,
      docEl,
    };
  }

  it('mutates slots in place via /_gt/switch, caches reverse switches, pre-fetches lazy chunks, and rejects M.i on failure', async () => {
    let failLazy = false;
    const { win, fetchMock, docEl } = bootRuntime(async (url) => {
      const parsed = new URL(url, 'https://app.example');
      const locale = parsed.searchParams.get('locale');
      const ids = parsed.searchParams.get('chunks')!.split(',');
      if (failLazy && ids.includes('lazy1')) {
        return { ok: false, status: 503, json: async () => ({}) };
      }
      const chunks: Record<string, unknown[]> = {};
      for (const id of ids) {
        if (id === 'entry1')
          chunks[id] = locale === 'fr' ? ['Bonjour'] : ['Hello'];
        if (id === 'lazy1')
          chunks[id] = locale === 'fr' ? ['Paresseux'] : ['Lazy'];
      }
      return { ok: true, status: 200, json: async () => ({ chunks }) };
    });

    const entrySlots = win.__gtM('entry1', ['Hello']);
    const ticks = vi.fn();
    win.__gtLive.u(ticks);

    // Live switch en -> fr
    await win.__gtLive.s('fr');
    expect(entrySlots).toEqual(['Bonjour']);
    expect(win.__gtLive.c()).toBe('fr');
    expect(docEl.lang).toBe('fr');
    expect(ticks).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Switch back fr -> en hits cache (0 fetches!)
    await win.__gtLive.s('en');
    expect(entrySlots).toEqual(['Hello']);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Switch en -> fr again (cached!), then load lazy chunk with M.i failure -> rejects instead of freezing English
    await win.__gtLive.s('fr');
    failLazy = true;
    const loader = vi.fn(async () => ({ slots: win.__gtM('lazy1', ['Lazy']) }));
    await expect(win.__gtM.i(loader, ['lazy1'])).rejects.toThrow('switch 503');
    expect(loader).not.toHaveBeenCalled();

    // Retry M.i after network recovers -> pre-fetches French and patches slot array before module finishes
    failLazy = false;
    const loaded = (await win.__gtM.i(loader, ['lazy1'])) as {
      slots: unknown[];
    };
    expect(loaded.slots).toEqual(['Paresseux']);

    // Disable i18n -> restores default locale slots, re-enable -> restores fr
    await win.__gtLive.e(false);
    expect(entrySlots).toEqual(['Hello']);
    expect(loaded.slots).toEqual(['Lazy']);
    await win.__gtLive.e(true);
    expect(entrySlots).toEqual(['Bonjour']);
    expect(loaded.slots).toEqual(['Paresseux']);
  });
});
