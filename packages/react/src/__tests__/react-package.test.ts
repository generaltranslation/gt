import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';
import ts from 'typescript';
import { assert, beforeAll, describe, expect, it } from 'vitest';

const packageRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const runtimeArtifactNames = [
  'index.rsc.cjs',
  'index.rsc.mjs',
  'index.client.cjs',
  'index.client.mjs',
  'index.server.cjs',
  'index.server.mjs',
  'compat.rsc.cjs',
  'compat.rsc.mjs',
  'compat.client.cjs',
  'compat.client.mjs',
  'compat.server.cjs',
  'compat.server.mjs',
  'chunk-translations.cjs',
  'chunk-translations.mjs',
  'testing.cjs',
  'testing.mjs',
  'spa.cjs',
  'spa.mjs',
].sort();
const builtArtifacts = runtimeArtifactNames.map((artifact) =>
  join(packageRoot, 'dist', artifact)
);

function hasBuiltArtifacts(): boolean {
  return builtArtifacts.every((artifact) => existsSync(artifact));
}

function buildPackage(): void {
  // npm_execpath may be a JS CLI (corepack pnpm.cjs, runnable via node) or
  // a native binary (mise-installed pnpm on CI, runnable directly).
  const npmExecpath = process.env.npm_execpath;
  const isJsCli = npmExecpath !== undefined && /\.[cm]?js$/.test(npmExecpath);
  const command = isJsCli ? process.execPath : (npmExecpath ?? 'pnpm');
  const args = isJsCli ? [npmExecpath, 'run', 'build'] : ['run', 'build'];
  execFileSync(command, args, { cwd: packageRoot, stdio: 'pipe' });
}

function node(args: string[]): void {
  execFileSync(process.execPath, args, { cwd: packageRoot, stdio: 'pipe' });
}

function isAllowedExternalizedSubpath(
  file: string,
  specifier: string
): boolean {
  // Entries keep shared React context and singletons external.
  return (
    (/^(?:index|compat|testing|spa)\./.test(file) &&
      (specifier.startsWith('@generaltranslation/react-core/') ||
        specifier.startsWith('gt-i18n/'))) ||
    // chunk-translations shares gt-react's stores, and bundles nothing the
    // app's bundle already holds for gt-i18n
    (file.startsWith('chunk-translations.') &&
      (specifier.startsWith('@generaltranslation/react-core/') ||
        specifier === 'generaltranslation/diagnostics'))
  );
}

describe('gt-react package exports', () => {
  beforeAll(() => {
    if (hasBuiltArtifacts()) return;
    buildPackage();
  });

  // One Node process per condition set: CJS is loaded with require() and ESM
  // with import() from the same script.
  it('loads named exports, and none that only a browser runs, then gt-react/testing with gt-react/spa, from built CJS and ESM entrypoints', () => {
    node([
      '-e',
      `
          const assert = require('node:assert/strict');

          (async () => {
            for (const [format, react] of [
              ['cjs', require('gt-react')],
              ['esm', await import('gt-react')],
            ]) {
              for (const name of [
                'GTProvider',
                'T',
                'parseLocale',
                'GtInternalVar',
                'GtInternalRuntimeTranslateJsx',
              ]) {
                assert.equal(typeof react[name], 'function', format + ' ' + name);
              }
              // An entry exports only what runs where it is loaded, and an initializeGTSPA() app takes its three from gt-react/spa.
              for (const name of [
                't',
                'm',
                'initializeGTSPA',
                'createOrUpdateBrowserConditionStore',
              ]) {
                assert.equal(name in react, false, format + ' ' + name);
              }
            }
            for (const [format, testing, spa] of [
              ['cjs', require('gt-react/testing'), require('gt-react/spa')],
              ['esm', await import('gt-react/testing'), await import('gt-react/spa')],
            ]) {
              testing.initializeGT({ defaultLocale: 'fr', locales: ['fr'] });
              testing.createOrUpdateBrowserConditionStore({});
              assert.equal(testing.getDefaultLocale(), 'fr', format);
              // The testing entry stands in for gt-react/spa too, with the same t.
              assert.equal(testing.t, spa.t, format);
              assert.equal(testing.t\`Save\`, 'Save', format);
            }
          })().catch((error) => {
            console.error(error);
            process.exit(1);
          });
        `,
    ]);
  });

  it('exports t, m and initializeGTSPA from gt-react/spa alone, whatever the conditions', () => {
    for (const conditions of [[], ['--conditions=browser']]) {
      node([
        ...conditions,
        '--input-type=module',
        '-e',
        `
          import assert from 'node:assert/strict';
          import * as react from 'gt-react';
          import * as spa from 'gt-react/spa';

          assert.deepEqual(Object.keys(spa).sort(), ['initializeGTSPA', 'm', 't']);
          for (const name of Object.keys(spa)) {
            assert.equal(name in react, false, name);
          }
        `,
      ]);
    }
  });

  it.each(['workerd', 'worker'])(
    'resolves server entrypoints when %s and browser conditions are active',
    (workerCondition) => {
      node([
        `--conditions=${workerCondition}`,
        '--conditions=browser',
        '--input-type=module',
        '-e',
        `
          import assert from 'node:assert/strict';
          import { createRequire } from 'node:module';

          assert.match(
            createRequire(import.meta.url).resolve('gt-react'),
            /\\/dist\\/index\\.server\\.cjs$/
          );
          assert.match(
            import.meta.resolve('gt-react'),
            /\\/dist\\/index\\.server\\.mjs$/
          );
        `,
      ]);
    }
  );

  it('prefers the RSC implementation, which lacks t and m, over worker and browser conditions', () => {
    node([
      '--conditions=react-server',
      '--conditions=workerd',
      '--conditions=worker',
      '--conditions=browser',
      '-e',
      `
          const assert = require('node:assert/strict');
          assert.equal(
            require.resolve('gt-react').endsWith('/dist/index.rsc.cjs'),
            true
          );
          assert.equal('t' in require('gt-react'), false);
          assert.equal('m' in require('gt-react'), false);
        `,
    ]);
  });

  it('exposes the message API on the client, server and RSC entries', () => {
    node([
      '-e',
      `
          const assert = require('node:assert/strict');
          const client = require('./dist/index.client.cjs');
          const server = require('./dist/index.server.cjs');
          const rsc = require('./dist/index.rsc.cjs');
          const pure = require('@generaltranslation/react-core/pure');
          const hooks = require('@generaltranslation/react-core/hooks');
          const i18n = require('gt-i18n');

          for (const [entryName, entry] of Object.entries({ client, server, rsc })) {
            for (const name of [
              'msg', 'isMsg', 'mSource', 'derive', 'plural', 'ordinal', 'select',
              'num', 'date', 'time', 'part', 'n',
            ]) {
              assert.equal(entry[name], i18n[name], entryName + ' ' + name);
            }
            for (const name of [
              'decodeMsg', 'decodeOptions', 'gtFallback', 'declareVar',
              'decodeVars', 'GtInternalRuntimeTranslateString',
            ]) {
              assert.equal(name in entry, false, entryName + ' ' + name);
            }
          }

          // The t and m of gt-react/spa are react-core's guarded ones, not gt-i18n's.
          const spa = require('./dist/spa.cjs');
          assert.equal(spa.t, pure.t);
          assert.equal(spa.m, pure.m);
          assert.deepEqual(
            Object.keys(client).filter((name) => !['getLocale', 'setLocale', 'onLocaleChange', 'createOrUpdateBrowserConditionStore'].includes(name)).sort(),
            Object.keys(server).sort()
          );
          assert.equal('t' in rsc, false);
          assert.equal('m' in rsc, false);

          for (const name of ['useGT', 'useMessages']) {
            assert.equal(client[name], hooks[name], name);
            assert.equal(server[name], hooks[name], name);
            // Server components load the request locale instead of reading context.
            assert.equal(typeof rsc[name], 'function', name);
            assert.notEqual(rsc[name], hooks[name], name);
          }
        `,
    ]);
  });

  it.each([
    [[], 'compat.server'],
    [['--conditions=browser'], 'compat.client'],
    [['--conditions=workerd', '--conditions=browser'], 'compat.server'],
    [['--conditions=react-server', '--conditions=browser'], 'compat.rsc'],
  ])('resolves gt-react/compat with %j to %s', (conditions, file) => {
    node([
      ...conditions,
      '-e',
      `
          const assert = require('node:assert/strict');
          assert.equal(
            require.resolve('gt-react/compat').endsWith(${JSON.stringify(`/dist/${file}.cjs`)}),
            true
          );
        `,
    ]);
  });

  it('declares for Node and workers what the server entry exports, which is not the functions of the browser', () => {
    const path = (file: string) => join(packageRoot, 'dist', file);
    // One program for the three entries, without the standard library or any @types: the names an entry exports need neither, and a program for each took most of the test's time.
    const program = ts.createProgram(
      ['index.types.d.mts', 'index.server.d.mts', 'spa.d.mts'].map(path),
      { skipLibCheck: true, noLib: true, types: [] }
    );
    const checker = program.getTypeChecker();
    const declared = (file: string) =>
      checker
        .getExportsOfModule(
          checker.getSymbolAtLocation(program.getSourceFile(path(file))!)!
        )
        .map((symbol) => symbol.name);
    const browserOnly = [
      'getLocale',
      'setLocale',
      'onLocaleChange',
      'createOrUpdateBrowserConditionStore',
    ];
    const shared = declared('index.types.d.mts');
    const server = declared('index.server.d.mts');

    // What a bundler resolves, for a browser app.
    expect(shared).toEqual(expect.arrayContaining(browserOnly));
    expect(shared.filter((name) => !browserOnly.includes(name)).sort()).toEqual(
      [...server].sort()
    );
    // An initializeGTSPA() app takes these from gt-react/spa, so no other app can import them.
    const spa = declared('spa.d.mts');
    for (const name of ['t', 'm', 'initializeGTSPA']) {
      expect(spa).toContain(name);
      expect(shared).not.toContain(name);
    }
    // What TypeScript resolves for each kind of project: the order of the conditions decides it.
    const resolved = (options: ts.CompilerOptions, mode: ts.ResolutionMode) =>
      ts.resolveModuleName(
        'gt-react',
        join(packageRoot, 'src', 'consumer.ts'),
        options,
        ts.sys,
        undefined,
        undefined,
        mode
      ).resolvedModule?.resolvedFileName;
    const nodeNext = {
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
    };
    const bundler = {
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
    };
    const cases: [ts.CompilerOptions, string][] = [
      [nodeNext, 'index.server'],
      [{ ...bundler, customConditions: ['worker'] }, 'index.server'],
      [{ ...bundler, customConditions: ['workerd'] }, 'index.server'],
      [bundler, 'index.types'],
      [{ ...nodeNext, customConditions: ['browser'] }, 'index.types'],
    ];
    for (const [options, entry] of cases) {
      // An import and a require() each have their own declarations.
      for (const [mode, extension] of [
        [ts.ModuleKind.ESNext, 'd.mts'],
        [ts.ModuleKind.CommonJS, 'd.cts'],
      ] as const) {
        // TypeScript answers with forward slashes on every platform.
        expect(
          normalize(resolved(options, mode) ?? ''),
          `${JSON.stringify(options)} ${extension}`
        ).toBe(join(packageRoot, 'dist', `${entry}.${extension}`));
      }
    }
  });

  it('loads the dictionary API from built ESM compat entrypoints', () => {
    for (const conditions of [[], ['--conditions=browser']]) {
      node([
        ...conditions,
        '--input-type=module',
        '-e',
        `
          import assert from 'node:assert/strict';
          import * as compat from 'gt-react/compat';
          import * as react from 'gt-react';

          assert.equal(typeof compat.GTProvider, 'function');
          assert.equal(typeof compat.useTranslations, 'function');
          assert.equal(typeof compat.initializeGTDictionary, 'function');
          assert.equal('useTranslations' in react, false);
        `,
      ]);
    }
  });

  it('preserves use client in emitted client entrypoints', () => {
    for (const file of [
      'dist/index.client.cjs',
      'dist/index.client.mjs',
      'dist/index.server.cjs',
      'dist/index.server.mjs',
      'dist/compat.client.cjs',
      'dist/compat.client.mjs',
      'dist/compat.server.cjs',
      'dist/compat.server.mjs',
    ]) {
      expect(readFileSync(join(packageRoot, file), 'utf8')).toMatch(
        /^['"]use client['"];?/
      );
    }
  });

  async function bundleClientExport(name: string) {
    const result = await build({
      stdin: {
        contents: `export { ${name} } from 'gt-react'`,
        resolveDir: packageRoot,
      },
      bundle: true,
      format: 'esm',
      external: ['react', 'react-dom'],
      metafile: true,
      write: false,
      logLevel: 'silent',
      define: { 'process.env.NODE_ENV': '"production"' },
    });
    const [bundle] = Object.values(result.metafile.outputs);
    assert.isDefined(bundle);
    expect(bundle.exports).toEqual([name]);
    const inputs = Object.entries(bundle.inputs)
      .filter(([, input]) => input.bytesInOutput > 0)
      .map(([path]) => path);
    const [output] = result.outputFiles;
    assert.isDefined(output);
    return { inputs, output, modules: result.metafile.inputs };
  }

  it('resolves the browser entry without server modules before tree shaking', async () => {
    const { modules, inputs } = await bundleClientExport('T');
    // Vessel checks resolved files even when the app never calls parseLocale.
    const imports = Object.values(modules).flatMap((mod) => mod.imports);
    expect(
      imports.filter(
        ({ original, path }) =>
          original === '@generaltranslation/web/server' ||
          /(?:^|[./])server\.[cm]?js$/.test(path)
      )
    ).toEqual([]);
    expect(
      inputs.filter((path) => path.endsWith('/utils/request.mjs'))
    ).toEqual([]);
  });

  it('keeps formatting out of a useLocale-only bundle', async () => {
    const { inputs } = await bundleClientExport('useLocale');
    expect(inputs.filter((path) => /\/(format|icu)\//.test(path))).toEqual([]);
  });

  it('keeps react-core and browser setup out of a msg-only bundle', async () => {
    const { inputs, output } = await bundleClientExport('msg');
    expect(inputs.filter((path) => path.includes('/react-core/'))).toEqual([]);

    // Browser setup is inlined into the entry, so it has no separate metafile input.
    expect(output.text).not.toContain(
      'An API key reached production browser code'
    );
    expect(output.text).not.toMatch(/\bnavigator\??\.languages\b/);
    expect(output.text).not.toContain('oncePerTask(');
  });

  it('keeps the dev-only localStorage cache out of the initial client entrypoint', () => {
    const runtimeArtifacts = readdirSync(join(packageRoot, 'dist')).filter(
      (file) => /\.(cjs|mjs)$/.test(file)
    );
    expect(runtimeArtifacts).toEqual(
      expect.arrayContaining(runtimeArtifactNames)
    );

    const clientEntries = ['dist/index.client.cjs', 'dist/index.client.mjs'];
    for (const file of clientEntries) {
      expect(readFileSync(join(packageRoot, file), 'utf8')).not.toContain(
        'gt:tx:'
      );
    }

    const cacheChunks = runtimeArtifacts.filter((file) =>
      file.startsWith('LocalStorageTranslationCache-')
    );
    expect(cacheChunks).toHaveLength(2);
    for (const file of cacheChunks) {
      expect(readFileSync(join(packageRoot, 'dist', file), 'utf8')).toContain(
        'gt:tx:'
      );
    }
  });

  it('bundles workspace subpath imports in runtime artifacts', () => {
    const workspaceSubpathImportPattern =
      /(?:(?:import|export)\s+(?:[^"']+\s+from\s+)?|require\(\s*)["']((?:@generaltranslation\/format|@generaltranslation\/react-core|generaltranslation|gt-i18n)\/[^"']+)["']/g;
    const externalizedSubpaths = readdirSync(join(packageRoot, 'dist'))
      .filter((file) => /\.(cjs|mjs)$/.test(file))
      .flatMap((file) => {
        const code = readFileSync(join(packageRoot, 'dist', file), 'utf8');
        return [...code.matchAll(workspaceSubpathImportPattern)].map(
          (match) => `${file}: ${match[1]}`
        );
      })
      .filter((externalizedSubpath) => {
        const [file, specifier] = externalizedSubpath.split(': ');
        return !isAllowedExternalizedSubpath(file, specifier);
      });

    expect(externalizedSubpaths).toEqual([]);
  });
});
