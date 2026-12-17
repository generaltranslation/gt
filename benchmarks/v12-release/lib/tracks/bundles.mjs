import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { addBytes, measureBytes, toKB } from '../stats.mjs';

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
    srv.on('error', reject);
  });
}

const REACT_EXTERNALS = [
  'react',
  'react-dom',
  'react/jsx-runtime',
  'react-dom/client',
  'react/jsx-dev-runtime',
];

const NEXT_EXTERNALS = [
  ...REACT_EXTERNALS,
  'next',
  'next/server',
  'server-only',
];

const IMPORT_SHAPES = [
  {
    id: 'use-locale',
    label: '`useLocale` only (validates #3325)',
    stable: `import { useLocale } from 'gt-react';\nconsole.log(useLocale);`,
    v12: `import { useLocale } from 'gt-react';\nconsole.log(useLocale);`,
  },
  {
    id: 'msg',
    label: '`msg` only (validates #3302)',
    stable: `import { msg } from 'gt-react';\nconsole.log(msg);`,
    v12: `import { msg } from 'gt-react';\nconsole.log(msg);`,
  },
  {
    id: 'provider-usegt',
    label: '`GTProvider` + `useGT` (validates #3000 + #3325)',
    stable: `import { GTProvider, useGT } from 'gt-react';\nconsole.log(GTProvider, useGT);`,
    v12: `import { GTProvider, useGT } from 'gt-react';\nconsole.log(GTProvider, useGT);`,
  },
  {
    id: 'spa-usegt',
    label: '`initializeGTSPA` + `useGT` (SPA setup)',
    stable: `import { initializeGTSPA, useGT } from 'gt-react';\nconsole.log(initializeGTSPA, useGT);`,
    v12: `import { initializeGTSPA } from 'gt-react/spa';\nimport { useGT } from 'gt-react';\nconsole.log(initializeGTSPA, useGT);`,
  },
  {
    id: 'spa-typical',
    label:
      'Typical SPA (`initializeGTSPA`, `t`, `useGT`, `<T>`, `<Var>`, `<Plural>`, `<LocaleSelector>`)',
    stable: `import { initializeGTSPA, t, useGT, T, Var, Plural, LocaleSelector } from 'gt-react';\nconsole.log(initializeGTSPA, t, useGT, T, Var, Plural, LocaleSelector);`,
    v12: `import { initializeGTSPA, t } from 'gt-react/spa';\nimport { useGT, T, Var, Plural, LocaleSelector } from 'gt-react';\nconsole.log(initializeGTSPA, t, useGT, T, Var, Plural, LocaleSelector);`,
  },
  {
    id: 'client-all',
    label: 'Whole `gt-react` client entry (`import *`)',
    stable: `import * as gt from 'gt-react';\nconsole.log(gt);`,
    v12: `import * as gt from 'gt-react';\nconsole.log(gt);`,
  },
];

async function bundleViteShape(sidePkgDir, entryFile) {
  const viteEntry = pathToFileURL(
    path.join(sidePkgDir, 'node_modules/vite/dist/node/index.js')
  ).href;
  const { build } = await import(viteEntry);
  const res = await build({
    root: sidePkgDir,
    configFile: false,
    logLevel: 'silent',
    mode: 'production',
    build: {
      write: false,
      minify: true,
      modulePreload: false,
      target: 'es2022',
      rolldownOptions: {
        input: entryFile,
        external: REACT_EXTERNALS,
        preserveEntrySignatures: false,
      },
    },
  });
  const chunks = (Array.isArray(res) ? res[0] : res).output.filter(
    (o) => o.type === 'chunk'
  );
  const byName = new Map(chunks.map((c) => [c.fileName, c]));
  const eager = new Set();
  const visit = (c) => {
    if (eager.has(c.fileName)) return;
    eager.add(c.fileName);
    for (const imp of c.imports) {
      if (byName.has(imp)) visit(byName.get(imp));
    }
  };
  for (const c of chunks) {
    if (c.isEntry) visit(c);
  }
  let total = { raw: 0, gzip: 0, brotli: 0 };
  let eagerCode = '';
  for (const c of chunks) {
    if (eager.has(c.fileName)) {
      total = addBytes(total, measureBytes(c.code));
      eagerCode += c.code + '\n';
    }
  }
  return { ...total, eagerCode };
}

async function bundleEsbuild(
  sidePkgDir,
  entryFile,
  { platform = 'browser', external = REACT_EXTERNALS } = {}
) {
  const req = createRequire(path.join(sidePkgDir, 'package.json'));
  const esbuild = req('esbuild');
  const res = await esbuild.build({
    entryPoints: [entryFile],
    bundle: true,
    write: false,
    minify: true,
    format: 'esm',
    platform,
    target: 'es2022',
    conditions:
      platform === 'browser'
        ? ['browser', 'import', 'module', 'default']
        : ['node', 'import', 'module', 'default'],
    define: { 'process.env.NODE_ENV': '"production"' },
    external,
    legalComments: 'none',
    logLevel: 'silent',
    absWorkingDir: sidePkgDir,
  });
  return measureBytes(Buffer.from(res.outputFiles[0].contents));
}

function buildTypicalViteSpa(appDir, side, sidePkgDir, isControl) {
  fs.rmSync(appDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(appDir, 'src', '_gt'), { recursive: true });
  fs.symlinkSync(
    path.join(sidePkgDir, 'node_modules'),
    path.join(appDir, 'node_modules')
  );
  const w = (rel, s) => fs.writeFileSync(path.join(appDir, rel), s);
  const isV12 = side === 'v12';

  w(
    'package.json',
    JSON.stringify({
      name: `vite-bundle-${side}`,
      private: true,
      type: 'module',
    }) + '\n'
  );
  w(
    'gt.config.json',
    JSON.stringify({
      defaultLocale: 'en',
      locales: ['fr'],
      files: { gt: { output: 'src/_gt/[locale].json' } },
    }) + '\n'
  );

  const imports = [
    "import { defineConfig } from 'vite';",
    "import react from '@vitejs/plugin-react';",
  ];
  const plugins = ['react()'];
  if (!isControl) {
    imports.push(
      "import { vite as gtCompiler } from '@generaltranslation/compiler';"
    );
    imports.push(
      "import gtConfig from './gt.config.json' with { type: 'json' };"
    );
    plugins.push('gtCompiler(gtConfig)');
    if (isV12) {
      imports.push("import { gtReact } from 'gt-react/vite';");
      plugins.push('gtReact()');
    }
  }
  w(
    'vite.config.ts',
    `${imports.join('\n')}
const recordChunkModules = {
  name: 'bench-chunk-modules',
  generateBundle(_opts: unknown, bundle: Record<string, { type: string; modules?: Record<string, { renderedLength?: number }> }>) {
    const out: Record<string, Array<{ id: string; bytes: number }>> = {};
    for (const [fileName, item] of Object.entries(bundle)) {
      if (item.type !== 'chunk') continue;
      out[fileName] = Object.entries(item.modules || {})
        .filter(([, m]) => (m.renderedLength || 0) > 0)
        .map(([id, m]) => ({ id, bytes: m.renderedLength || 0 }));
    }
    this.emitFile({
      type: 'asset',
      fileName: '.vite/chunk-modules.json',
      source: JSON.stringify(out),
    });
  },
};
export default defineConfig({ plugins: [${plugins.join(', ')}, recordChunkModules], build: { manifest: true, modulePreload: { polyfill: false } } });
`
  );
  w(
    'index.html',
    `<!doctype html><html><body><div id="root"></div><script type="module" src="/src/index.ts"></script></body></html>\n`
  );
  w('src/_gt/fr.json', '{}\n');

  if (isControl) {
    w('src/index.ts', `await import('./main');\n`);
    w(
      'src/App.tsx',
      `export default function App() {
  return (
    <main>
      <header><span>Dashboard</span><select><option>en</option></select></header>
      <p>Welcome back, Ada. You have 3 items.</p>
    </main>
  );
}\n`
    );
  } else {
    w(
      'src/loadTranslations.ts',
      `export default async function loadTranslations(locale: string) {\n  try { return (await import(\`./_gt/\${locale}.json\`)).default; }\n  catch { return {}; }\n}\n`
    );
    w(
      'src/index.ts',
      `import { initializeGTSPA } from '${isV12 ? 'gt-react/spa' : 'gt-react'}';\nimport gtConfig from '../gt.config.json';\nimport loadTranslations from './loadTranslations';\nawait initializeGTSPA({ ...gtConfig, loadTranslations });\nawait import('./main');\n`
    );
    const plural = isV12
      ? `<Plural n={3} one={<>1 item</>}>3 items</Plural>`
      : `<Plural n={3} one={<>1 item</>} other={<>3 items</>} />`;
    const hook = isV12 ? 't`Dashboard`' : "t('Dashboard')";
    const spaTImport = isV12
      ? "import { t as spaT } from 'gt-react/spa';"
      : "import { t as spaT } from 'gt-react';";
    const spaTCall = isV12 ? 'spaT`Footer note`' : "spaT('Footer note')";
    w(
      'src/App.tsx',
      `import { T, Var, Plural, LocaleSelector, useGT } from 'gt-react';
${spaTImport}
export default function App() {
  const t = useGT();
  return (
    <main>
      <header><span>{${hook}}</span><LocaleSelector /></header>
      <T><p>Welcome back, <Var>{'Ada'}</Var>. You have ${plural}.</p></T>
      <footer>{${spaTCall}}</footer>
    </main>
  );
}\n`
    );
  }
  w(
    'src/main.tsx',
    `import { createRoot } from 'react-dom/client';\nimport App from './App';\ncreateRoot(document.getElementById('root')!).render(<App />);\n`
  );

  const viteBin = path.join(sidePkgDir, 'node_modules', '.bin', 'vite');
  execFileSync(viteBin, ['build', '--logLevel', 'warn'], {
    cwd: appDir,
    stdio: ['ignore', 'pipe', 'inherit'],
  });

  const manifest = JSON.parse(
    fs.readFileSync(path.join(appDir, 'dist', '.vite', 'manifest.json'), 'utf8')
  );
  const visited = new Set();
  const jsFiles = new Set();
  const collect = (key, followMainDynamic = false) => {
    if (!key || visited.has(key) || !manifest[key]) return;
    visited.add(key);
    const entry = manifest[key];
    if (entry.file && entry.file.endsWith('.js')) jsFiles.add(entry.file);
    for (const imp of entry.imports || []) collect(imp, false);
    if (followMainDynamic) {
      for (const dyn of entry.dynamicImports || []) {
        if (dyn.endsWith('src/main.tsx')) collect(dyn, false);
      }
    }
  };
  collect('index.html', true);

  const chunkModules = JSON.parse(
    fs.readFileSync(
      path.join(appDir, 'dist', '.vite', 'chunk-modules.json'),
      'utf8'
    )
  );
  const eagerModules = [];
  for (const rel of jsFiles) {
    for (const mod of chunkModules[rel] || []) eagerModules.push(mod);
  }
  const allModules = Object.values(chunkModules).flat();

  let total = { raw: 0, gzip: 0, brotli: 0 };
  let allJs = '';
  for (const rel of jsFiles) {
    const content = fs.readFileSync(path.join(appDir, 'dist', rel), 'utf8');
    total = addBytes(total, measureBytes(content));
    allJs += content + '\n';
  }
  return { ...total, allJs, eagerModules, allModules };
}

async function buildMinimalNextApp(
  appDir,
  side,
  sidePkgDir,
  workDir,
  isControl
) {
  fs.rmSync(appDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(appDir, 'app'), { recursive: true });
  fs.mkdirSync(path.join(appDir, 'public', '_gt'), { recursive: true });
  fs.symlinkSync(
    path.join(sidePkgDir, 'node_modules'),
    path.join(appDir, 'node_modules')
  );
  const w = (rel, s) => fs.writeFileSync(path.join(appDir, rel), s);
  const isV12 = side === 'v12';

  w(
    'package.json',
    JSON.stringify({
      name: `next-bundle-${side}`,
      private: true,
      type: 'module',
    }) + '\n'
  );
  w(
    'gt.config.json',
    JSON.stringify({
      defaultLocale: 'en',
      locales: ['fr'],
      files: { gt: { output: 'public/_gt/[locale].json' } },
    }) + '\n'
  );
  w('public/_gt/fr.json', '{}\n');
  w(
    'loadTranslations.js',
    `export default async function loadTranslations(locale) {\n  try { return (await import(\`./public/_gt/\${locale}.json\`)).default; }\n  catch { return {}; }\n}\n`
  );

  if (isControl) {
    w(
      'next.config.mjs',
      `export default { turbopack: { root: ${JSON.stringify(workDir)} } };\n`
    );
    w(
      'app/layout.jsx',
      `export default function RootLayout({ children }) {\n  return <html lang="en"><body>{children}</body></html>;\n}\n`
    );
    w(
      'app/client-panel.jsx',
      `'use client';\nexport function ClientPanel() {\n  return <section><span>Dashboard</span><p>Welcome back, Ada. You have 3 items.</p></section>;\n}\n`
    );
  } else {
    w(
      'next.config.mjs',
      `import { withGTConfig } from 'gt-next/config';\nexport default withGTConfig({ turbopack: { root: ${JSON.stringify(workDir)} } }, { defaultLocale: 'en', locales: ['fr'], loadTranslationsPath: './loadTranslations.js' });\n`
    );
    w(
      'app/layout.jsx',
      `import { GTProvider } from 'gt-next';\nexport default function RootLayout({ children }) {\n  return <html lang="en"><body><GTProvider>{children}</GTProvider></body></html>;\n}\n`
    );
    const plural = isV12
      ? `<Plural n={3} one={<>1 item</>}>3 items</Plural>`
      : `<Plural n={3} one={<>1 item</>} other={<>3 items</>} />`;
    const hook = isV12 ? 't`Dashboard`' : "t('Dashboard')";
    w(
      'app/client-panel.jsx',
      `'use client';\nimport { T, Var, Plural, LocaleSelector, useGT } from 'gt-next';\nexport function ClientPanel() {\n  const t = useGT();\n  return <section><span>{${hook}}</span><LocaleSelector /><T><p>Welcome back, <Var>{'Ada'}</Var>. You have ${plural}.</p></T></section>;\n}\n`
    );
  }
  w(
    'app/page.jsx',
    `import { ClientPanel } from './client-panel';\nexport default function Page() {\n  return <main><ClientPanel /></main>;\n}\n`
  );

  const nextBin = path.join(sidePkgDir, 'node_modules', '.bin', 'next');
  execFileSync(nextBin, ['build'], {
    cwd: appDir,
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });

  // Serve one GET / via `next start` so both static and dynamic routes return their exact first-load scripts.
  const port = await getFreePort();
  const proc = spawn(
    nextBin,
    ['start', '-H', '127.0.0.1', '-p', String(port)],
    {
      cwd: appDir,
      env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
      stdio: 'ignore',
    }
  );
  let exitInfo = null;
  const exitPromise = new Promise((resolve) => {
    proc.once('exit', (code, signal) => {
      exitInfo = { code, signal };
      resolve(exitInfo);
    });
    proc.once('error', (err) => {
      exitInfo = { err };
      resolve(exitInfo);
    });
  });

  let html = '';
  try {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      if (exitInfo) {
        throw new Error(
          `Next.js server exited early during bundle probe (${appDir}): ${JSON.stringify(exitInfo)}`
        );
      }
      try {
        const res = await fetch(`http://127.0.0.1:${port}/`);
        if (res.ok) {
          html = await res.text();
          break;
        }
      } catch {
        // server still booting
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    if (!html) {
      throw new Error(`Next.js bundle probe failed to fetch / (${appDir})`);
    }
  } finally {
    if (!exitInfo) proc.kill('SIGTERM');
    await exitPromise;
  }

  let total = { raw: 0, gzip: 0, brotli: 0 };
  let allJs = '';
  const seen = new Set();
  for (const match of html.matchAll(
    /<script[^>]+src="(\/_next\/static\/[^"]+\.js)"/g
  )) {
    const rel = match[1].replace(/^\/_next\//, '');
    if (seen.has(rel)) continue;
    seen.add(rel);
    const full = path.join(appDir, '.next', rel);
    if (fs.existsSync(full)) {
      const content = fs.readFileSync(full, 'utf8');
      total = addBytes(total, measureBytes(content));
      allJs += content + '\n';
    }
  }
  return { ...total, allJs };
}

export async function runBundlesTrack(ctx) {
  const trackDir = path.join(ctx.workDir, 'bundles');
  fs.mkdirSync(trackDir, { recursive: true });

  // 1. Isolated browser import shapes (Vite 8 + esbuild)
  const viteShapeRows = [];
  const esbuildShapeRows = [];
  for (const shape of IMPORT_SHAPES) {
    const res = {};
    for (const side of ['stable', 'v12']) {
      const pkgDir = side === 'v12' ? ctx.v12Dir : ctx.stableDir;
      const shapesDir = path.join(pkgDir, 'shapes');
      fs.mkdirSync(shapesDir, { recursive: true });
      const entryFile = path.join(shapesDir, `shape-${shape.id}.js`);
      fs.writeFileSync(entryFile, shape[side] + '\n');
      res[side] = {
        vite: await bundleViteShape(pkgDir, entryFile),
        esbuild: await bundleEsbuild(pkgDir, entryFile),
      };
    }
    viteShapeRows.push({
      label: shape.label,
      stable: toKB(res.stable.vite.brotli),
      v12: toKB(res.v12.vite.brotli),
      gzip: {
        stable: toKB(res.stable.vite.gzip),
        v12: toKB(res.v12.vite.gzip),
      },
      raw: {
        stable: toKB(res.stable.vite.raw),
        v12: toKB(res.v12.vite.raw),
      },
    });
    esbuildShapeRows.push({
      label: shape.label,
      stable: toKB(res.stable.esbuild.brotli),
      v12: toKB(res.v12.esbuild.brotli),
    });
  }

  // 2. gt-next/middleware ESM bundle size (validates Cyan's PR #3256)
  const mw = {};
  for (const side of ['stable', 'v12']) {
    const pkgDir = side === 'v12' ? ctx.v12Dir : ctx.stableDir;
    const shapesDir = path.join(pkgDir, 'shapes');
    fs.mkdirSync(shapesDir, { recursive: true });
    const entryFile = path.join(shapesDir, 'middleware.js');
    fs.writeFileSync(
      entryFile,
      `import { createNextMiddleware } from 'gt-next/middleware';\nexport default createNextMiddleware();\n`
    );
    mw[side] = await bundleEsbuild(pkgDir, entryFile, {
      platform: 'node',
      external: NEXT_EXTERNALS,
    });
  }

  // 3. Real Vite React SPA GT JS (vs no-GT control)
  const viteCtrl = buildTypicalViteSpa(
    path.join(trackDir, 'vite-control'),
    'v12',
    ctx.v12Dir,
    true
  );
  const viteStable = buildTypicalViteSpa(
    path.join(trackDir, 'vite-stable'),
    'stable',
    ctx.stableDir,
    false
  );
  const viteV12 = buildTypicalViteSpa(
    path.join(trackDir, 'vite-v12'),
    'v12',
    ctx.v12Dir,
    false
  );

  // 4. Real Next.js App Router first-load GT JS (vs no-GT control)
  const nextCtrl = await buildMinimalNextApp(
    path.join(trackDir, 'next-control'),
    'v12',
    ctx.v12Dir,
    ctx.workDir,
    true
  );
  const nextStable = await buildMinimalNextApp(
    path.join(trackDir, 'next-stable'),
    'stable',
    ctx.stableDir,
    ctx.workDir,
    false
  );
  const nextV12 = await buildMinimalNextApp(
    path.join(trackDir, 'next-v12'),
    'v12',
    ctx.v12Dir,
    ctx.workDir,
    false
  );

  // 5. Production dependency presence checks:
  // - Vite SPA: inspect contributing input modules (renderedLength > 0) in eager first-load chunks vs all emitted chunks.
  // - Next.js (Turbopack): string probes on emitted first-load <script> chunks (labeled explicitly as string probes).
  const sumModuleBytes = (mods, re) =>
    mods.reduce((acc, m) => (re.test(m.id) ? acc + m.bytes : acc), 0);

  const viteModuleProbes = [
    {
      name: 'Runtime API client (@generaltranslation/api)',
      re: /@generaltranslation\/api\//,
    },
    {
      name: 'Runtime translation client (generaltranslation/runtime)',
      re: /generaltranslation\/dist\/(runtime|runtimeTranslate)/,
    },
    {
      name: 'ICU string parser module',
      re: /@generaltranslation\/icu\/dist\/(index\.mjs|parser\/)/,
    },
    {
      name: 'I18nStore (@generaltranslation/react-core)',
      re: /\/I18nStore\.m?js$/,
    },
    {
      name: 'Dev localStorage cache (LocalStorageTranslationCache)',
      re: /LocalStorageTranslationCache/i,
    },
  ];
  const viteFirstLoadModules = viteModuleProbes.map((p) => {
    const stableEagerBytes = sumModuleBytes(viteStable.eagerModules, p.re);
    const stableAllBytes = sumModuleBytes(viteStable.allModules, p.re);
    const v12EagerBytes = sumModuleBytes(viteV12.eagerModules, p.re);
    const v12AllBytes = sumModuleBytes(viteV12.allModules, p.re);
    return {
      dependency: p.name,
      stableViteEager: stableEagerBytes > 0,
      stableViteAnyChunk: stableAllBytes > 0,
      v12ViteEager: v12EagerBytes > 0,
      v12ViteAnyChunk: v12AllBytes > 0,
    };
  });

  const nextStringProbeDefs = [
    {
      name: 'ICU string parser string (UNMATCHED_CLOSING_TAG)',
      pattern: 'UNMATCHED_CLOSING_TAG',
    },
    {
      name: 'Runtime API client header string (gt-api-version)',
      pattern: 'gt-api-version',
    },
    {
      name: 'Dev localStorage cache string (LocalStorageTranslationCache)',
      pattern: 'LocalStorageTranslationCache',
    },
  ];
  const nextFirstLoadStringProbes = nextStringProbeDefs.map((m) => ({
    probe: m.name,
    stableNextStringMatch: nextStable.allJs.includes(m.pattern),
    v12NextStringMatch: nextV12.allJs.includes(m.pattern),
  }));

  return {
    track: 'bundles',
    title:
      'Client JS and middleware bundle sizes (validating Cyan’s tree-shaking stack)',
    viteFirstLoadModules,
    nextFirstLoadStringProbes,
    metrics: [
      {
        id: 'real-app-gt-js',
        title:
          'Real-app GT share of first-load client JS (app minus no-GT control)',
        unit: 'kB',
        columns: ['stable', 'v12'],
        rows: [
          {
            label: 'Next.js App Router (Turbopack), gzip',
            stable: toKB(nextStable.gzip - nextCtrl.gzip),
            v12: toKB(nextV12.gzip - nextCtrl.gzip),
          },
          {
            label: 'Next.js App Router (Turbopack), brotli',
            stable: toKB(nextStable.brotli - nextCtrl.brotli),
            v12: toKB(nextV12.brotli - nextCtrl.brotli),
          },
          {
            label: 'Vite React SPA (Rolldown), brotli',
            stable: toKB(viteStable.brotli - viteCtrl.brotli),
            v12: toKB(viteV12.brotli - viteCtrl.brotli),
          },
          {
            label: 'Vite React SPA (Rolldown), gzip',
            stable: toKB(viteStable.gzip - viteCtrl.gzip),
            v12: toKB(viteV12.gzip - viteCtrl.gzip),
          },
          {
            label: '`gt-next/middleware` ESM, brotli',
            stable: toKB(mw.stable.brotli),
            v12: toKB(mw.v12.brotli),
          },
          {
            label: '`gt-next/middleware` ESM, minified raw',
            stable: toKB(mw.stable.raw),
            v12: toKB(mw.v12.raw),
          },
        ],
        notes:
          'Deterministic production builds. 1 kB = 1,000 bytes. Next.js sums <script src="/_next/static/..."> referenced by the rendered page HTML.',
      },
      {
        id: 'vite-import-shapes',
        title:
          'Isolated browser import shapes (Vite 8 / Rolldown, brotli, React external)',
        unit: 'kB',
        columns: ['stable', 'v12'],
        rows: viteShapeRows,
        notes:
          'Eager browser JS bytes emitted by Vite 8 in production mode (matches .size-limit.cjs methodology).',
      },
      {
        id: 'esbuild-import-shapes',
        title:
          'Isolated browser import shapes (esbuild, brotli, React external)',
        unit: 'kB',
        columns: ['stable', 'v12'],
        rows: esbuildShapeRows,
        notes:
          'Cross-check with esbuild. Note: esbuild retains ~7 kB brotli of dev code after early production returns in gt-react/spa.',
      },
    ],
    caveats: [
      `Vite production contributing-module check (bytes > 0 in eager first-load chunks vs any emitted chunk): ${JSON.stringify(viteFirstLoadModules)}`,
      `Next.js first-load <script> string probes (minified text match, not module-graph proof): ${JSON.stringify(nextFirstLoadStringProbes)}`,
      'esbuild retains more dev-only code in gt-react/spa than Vite/Rolldown due to statements after an early NODE_ENV === "production" return.',
    ],
  };
}
