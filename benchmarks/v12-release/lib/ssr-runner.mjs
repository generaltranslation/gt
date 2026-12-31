import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { writePseudoFr } from './pseudo.mjs';
import {
  createStablePostJsxEsbuildPlugin,
  createV12EsbuildCompilerPlugin,
} from './compiler-plugins.mjs';

const WORKER_PATH = fileURLToPath(new URL('./ssr-worker.mjs', import.meta.url));

export function createSsrEntrySource({
  renderProps = 'name="Ada" count={3}',
} = {}) {
  return `import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { renderToString } from 'react-dom/server';
import { GTProvider, getTranslationsSnapshot, initializeGT } from 'gt-react';
import { Page } from './Page';

const catalogDir = process.env.GT_CATALOG_DIR!;

async function loadTranslations(locale: string) {
  try {
    return JSON.parse(await readFile(path.join(catalogDir, \`\${locale}.json\`), 'utf8'));
  } catch {
    return {};
  }
}

initializeGT({ defaultLocale: 'en', locales: ['en', 'fr'], loadTranslations });

export async function renderPage(locale: string): Promise<string> {
  const translations = await getTranslationsSnapshot(locale);
  return renderToString(
    <GTProvider locale={locale} translations={translations as never}>
      <Page ${renderProps} />
    </GTProvider>
  );
}
`;
}

export function createControlEntrySource({
  renderProps = 'name="Ada" count={3}',
} = {}) {
  return `import { renderToString } from 'react-dom/server';
import { Page as PageFr } from './ControlFr';
import { Page as PageEn } from './ControlEn';

export async function renderPage(locale: string): Promise<string> {
  return renderToString(
    locale === 'fr' ? <PageFr ${renderProps} /> : <PageEn ${renderProps} />
  );
}
`;
}

export async function buildSsrApp({
  appDir,
  side,
  sidePkgDir,
  pageSource,
  controlFrSource = null,
  controlEnSource = null,
  renderProps = 'name="Ada" count={3}',
}) {
  fs.rmSync(appDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(appDir, 'src', '_gt'), { recursive: true });
  fs.mkdirSync(path.join(appDir, 'dist'), { recursive: true });
  fs.symlinkSync(
    path.join(sidePkgDir, 'node_modules'),
    path.join(appDir, 'node_modules')
  );

  const sidePkg = JSON.parse(
    fs.readFileSync(path.join(sidePkgDir, 'package.json'), 'utf8')
  );
  fs.writeFileSync(
    path.join(appDir, 'package.json'),
    JSON.stringify({ ...sidePkg, name: `ssr-${side}` }, null, 2) + '\n'
  );
  fs.writeFileSync(
    path.join(appDir, 'gt.config.json'),
    JSON.stringify(
      {
        defaultLocale: 'en',
        locales: ['fr'],
        files: { gt: { output: 'src/_gt/[locale].json' } },
      },
      null,
      2
    ) + '\n'
  );

  fs.writeFileSync(path.join(appDir, 'src', 'Page.tsx'), pageSource);
  fs.writeFileSync(
    path.join(appDir, 'src', 'entry.tsx'),
    createSsrEntrySource({ renderProps })
  );

  const gtBin = path.join(sidePkgDir, 'node_modules', '.bin', 'gt');
  execFileSync(gtBin, ['generate'], {
    cwd: appDir,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const catalogDir = path.join(appDir, 'src', '_gt');
  const pseudo = writePseudoFr(catalogDir);

  const req = createRequire(path.join(sidePkgDir, 'package.json'));
  const esbuild = req('esbuild');
  const common = {
    bundle: true,
    platform: 'node',
    format: 'esm',
    packages: 'external',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    absWorkingDir: appDir,
    logLevel: 'silent',
  };

  const entryNoCompiler = path.join(appDir, 'dist', 'entry.mjs');
  await esbuild.build({
    ...common,
    entryPoints: [path.join(appDir, 'src', 'entry.tsx')],
    outfile: entryNoCompiler,
  });

  const entryCompiler = path.join(appDir, 'dist', 'entry.compiler.mjs');
  const plugin =
    side === 'v12'
      ? createV12EsbuildCompilerPlugin(sidePkgDir)
      : createStablePostJsxEsbuildPlugin(sidePkgDir, /\/src\/Page\.tsx$/);
  await esbuild.build({
    ...common,
    entryPoints: [path.join(appDir, 'src', 'entry.tsx')],
    outfile: entryCompiler,
    plugins: [plugin],
  });

  let entryControl = null;
  if (controlFrSource && controlEnSource) {
    fs.writeFileSync(
      path.join(appDir, 'src', 'ControlFr.tsx'),
      controlFrSource
    );
    fs.writeFileSync(
      path.join(appDir, 'src', 'ControlEn.tsx'),
      controlEnSource
    );
    fs.writeFileSync(
      path.join(appDir, 'src', 'entry.control.tsx'),
      createControlEntrySource({ renderProps })
    );
    entryControl = path.join(appDir, 'dist', 'entry.control.mjs');
    await esbuild.build({
      ...common,
      entryPoints: [path.join(appDir, 'src', 'entry.control.tsx')],
      outfile: entryControl,
    });
  }

  return {
    catalogDir,
    pseudo,
    entryNoCompiler,
    entryCompiler,
    entryControl,
  };
}

export function runSsrSample({
  entryPath,
  catalogDir,
  locale,
  warmup,
  iters,
  expectedMarkers,
  expectedCanary,
}) {
  const out = execFileSync(
    process.execPath,
    [
      WORKER_PATH,
      entryPath,
      locale,
      String(warmup),
      String(iters),
      String(expectedMarkers),
      expectedCanary || '',
    ],
    {
      env: {
        ...process.env,
        NODE_ENV: 'production',
        GT_CATALOG_DIR: catalogDir,
      },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    }
  );
  return JSON.parse(out.trim());
}
