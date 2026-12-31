import { execFile } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { defaultLocaleCookieName } from '@generaltranslation/web/cookies';
import { describe, expect, it } from 'vitest';
import * as gtVue from '../index';
import * as spa from '../spa';

// Async so the vitest worker keeps answering RPC while tsc, pnpm and tsdown
// run; a blocking call on a loaded CI runner trips its 60s RPC timeout.
const run = promisify(execFile);

describe('gt-vue package layout', () => {
  it('exports the complete runtime API from the root entry point', () => {
    expect(Object.keys(gtVue).sort()).toEqual(
      [
        'Currency',
        'DateTime',
        'N',
        'Num',
        'Ordinal',
        'Plural',
        'RelativeTime',
        'Select',
        'T',
        'Var',
        'createGT',
        'initializeGT',
        'getTranslationsSnapshot',
        'parseLocale',
        'getGT',
        'getMessages',
        'getLocale',
        'setLocale',
        'onLocaleChange',
        'getLocaleProperties',
        'getDefaultLocale',
        'getLocales',
        'getVersionId',
        'resolveCanonicalLocale',
        'msg',
        'isMsg',
        'mSource',
        'derive',
        'plural',
        'ordinal',
        'select',
        'num',
        'date',
        'time',
        'part',
        'n',
        'useGT',
        'useLocale',
        'useMessages',
        'useSetLocale',
        'useDefaultLocale',
        'useCustomMapping',
        'useLocales',
        'useFormatLocales',
        'useLocaleDirection',
        'useLocaleProperties',
      ].sort()
    );
    expect(Object.keys(spa).sort()).toEqual(['initializeGTSPA', 'm', 't']);
  });

  it('shares the locale cookie and its reset across ESM and CommonJS', async () => {
    const { initializeGT } = await import('gt-vue');
    const { parseLocale }: typeof gtVue = createRequire(import.meta.url)(
      'gt-vue'
    );
    const config = { defaultLocale: 'en', locales: ['fr', 'de'] };
    const request = {
      headers: new Headers({
        cookie: `language=fr; ${defaultLocaleCookieName}=de`,
      }),
    };

    initializeGT({ ...config, localeCookieName: 'language' });
    expect(parseLocale(request)).toBe('fr');
    initializeGT(config);
    expect(parseLocale(request)).toBe('de');
  });

  it.each(['.d.mts', '.d.cts'])(
    'uses the single-parameter Vue 3.3 and 3.4 Ref in %s',
    (extension) => {
      const dist = fileURLToPath(new URL('../../dist', import.meta.url));
      const declarations = readdirSync(dist)
        .filter((name) => name.endsWith(extension))
        .map((name) => readFileSync(join(dist, name), 'utf8'))
        .join('\n');
      expect(declarations.match(/function useLocale\(\): (.*);/)?.[1]).toBe(
        'Readonly<Ref<string>>'
      );
    }
  );

  it('type-checks the public catalog and T prop contracts', async () => {
    const packageRoot = fileURLToPath(new URL('../..', import.meta.url));
    const fixtureDirectory = mkdtempSync(
      join(packageRoot, '.gt-vue-typecheck-')
    );
    const fixtures = {
      // TranslationCatalog accepts React rich-wire literals.
      'catalog.ts': `
        import { getLocale, type TranslationCatalog } from 'gt-vue';
        const locale: string = getLocale();

        const catalog = {
          rootFalse: false,
          rootTrue: true,
          rootNull: null,
          nestedFalse: { t: 'div', c: false },
          nestedTrue: { t: 'div', c: true },
          nestedNull: { t: 'div', c: { t: 'span', c: null } },
          branches: {
            t: 'Select',
            d: { t: 's', b: { active: true, inactive: false, empty: null } },
          },
        } satisfies TranslationCatalog;

        // @ts-expect-error React omits boolean and null values inside arrays.
        const invalidArray = [false] satisfies TranslationCatalog[string];

        void catalog;
        void invalidArray;
      `,
      // T publishes its documented metadata props and compiler aliases.
      't-props.ts': `
        import { T } from 'gt-vue';

        type TPublicProps = InstanceType<typeof T>['$props'];

        const documented = {
          context: 'welcome',
          id: 'welcome-id',
          maxChars: 80,
          requiresReview: true,
        } satisfies TPublicProps;
        const aliases = {
          $context: 'welcome',
          $id: 'welcome-id',
          $maxChars: 80,
          $requiresReview: true,
          _hash: 'compiled-hash',
        } satisfies TPublicProps;

        // @ts-expect-error maxChars must be numeric.
        const invalidMaxChars = { maxChars: '80' } satisfies TPublicProps;
        // @ts-expect-error requiresReview must be boolean.
        const invalidReview = { $requiresReview: 'yes' } satisfies TPublicProps;

        void documented;
        void aliases;
        void invalidMaxChars;
        void invalidReview;
      `,
    };
    for (const [name, source] of Object.entries(fixtures)) {
      writeFileSync(join(fixtureDirectory, name), source);
    }

    // One compiler process checks both fixtures; each tsc startup is costly.
    const result = await run(process.execPath, [
      join(packageRoot, 'node_modules/typescript/lib/tsc.js'),
      '--ignoreConfig',
      '--noEmit',
      '--strict',
      '--skipLibCheck',
      '--module',
      'ESNext',
      '--moduleResolution',
      'Bundler',
      '--target',
      'ES2022',
      ...Object.keys(fixtures).map((name) => join(fixtureDirectory, name)),
    ]).catch((error: Error & { stdout: string; stderr: string }) => error);
    rmSync(fixtureDirectory, { force: true, recursive: true });

    // tsc reports diagnostics on stdout; surface them in the failure.
    expect(result.stdout + result.stderr).toBe('');
    expect(result).not.toBeInstanceOf(Error);
  }, 30_000);

  it('publishes server-safe SPA guards and lets bundlers tree-shake non-SPA consumers', async () => {
    const packageRoot = fileURLToPath(new URL('../..', import.meta.url));
    const fixtureDirectory = mkdtempSync(
      join(packageRoot, '.gt-vue-tree-shaking-')
    );
    const packDirectory = join(fixtureDirectory, 'pack');
    const unpackDirectory = join(fixtureDirectory, 'unpacked');
    const nodeModulesDirectory = join(fixtureDirectory, 'node_modules');
    const outputDirectory = join(fixtureDirectory, 'output');
    mkdirSync(packDirectory);
    mkdirSync(unpackDirectory);
    mkdirSync(nodeModulesDirectory);
    mkdirSync(join(nodeModulesDirectory, '@generaltranslation'));

    try {
      await run(
        process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
        ['pack', '--pack-destination', packDirectory],
        { cwd: packageRoot }
      );
      const archive = readdirSync(packDirectory).find((file) =>
        file.endsWith('.tgz')
      );
      expect(archive).toBeDefined();
      await run('tar', [
        '-xzf',
        join(packDirectory, archive!),
        '-C',
        unpackDirectory,
      ]);

      for (const [name, target] of [
        ['gt-vue', join(unpackDirectory, 'package')],
        ['@generaltranslation/format', join(packageRoot, '..', 'format')],
        ['generaltranslation', join(packageRoot, '..', 'core')],
        ['gt-i18n', join(packageRoot, '..', 'i18n')],
        ['vue', realpathSync(join(packageRoot, 'node_modules', 'vue'))],
      ]) {
        symlinkSync(target, join(nodeModulesDirectory, name), 'junction');
      }

      // One child process covers the ESM and CommonJS server guards and the
      // runtime that both module formats must share.
      const serverGuard = `
        function assertServerGuard(runtime) {
          if (typeof runtime.initializeGTSPA !== 'function') process.exit(1);
          if (typeof runtime.t !== 'function') process.exit(1);
          try {
            runtime.t\`Server message\`;
            process.exit(1);
          } catch (error) {
            if (!String(error).includes('t() cannot run in a server-rendered environment')) process.exit(1);
          }
        }
      `;
      await run(
        process.execPath,
        [
          '--input-type=module',
          '--eval',
          `
              import { createRequire } from 'node:module';
              import { createSSRApp, h } from 'vue';
              import { renderToString } from 'vue/server-renderer';
              ${serverGuard}
              const require = createRequire(import.meta.url);
              const esm = await import('gt-vue/spa');
              const commonjs = require('gt-vue/spa');
              const {useGT} = require('gt-vue');
              assertServerGuard(esm);
              assertServerGuard(commonjs);

              let cookie = 'generaltranslation.locale=en';
              globalThis.document = {
                get cookie() { return cookie; },
                set cookie(value) { cookie = value; },
              };
              globalThis.window = { location: { reload() {} } };

              const esmPlugin = await esm.initializeGTSPA({ defaultLocale: 'en' });
              const commonjsPlugin = await commonjs.initializeGTSPA({ defaultLocale: 'en' });
              if (commonjsPlugin !== esmPlugin) process.exit(1);
              if (commonjs.t\`Shared source\` !== 'Shared source') process.exit(1);
              const Root = {
                setup() {
                  const t = useGT();
                  return () => h('p', t\`Shared component source\`);
                },
              };
              const html = await renderToString(createSSRApp(Root).use(esmPlugin));
              if (!html.includes('Shared component source')) process.exit(1);
            `,
        ],
        { cwd: fixtureDirectory }
      );

      for (const exportName of ['msg', 'useGT']) {
        const consumerEntry = join(
          fixtureDirectory,
          `consumer-${exportName}.mjs`
        );
        const consumerOutputDirectory = `${outputDirectory}-${exportName}`;
        writeFileSync(
          consumerEntry,
          `export { ${exportName} } from 'gt-vue';\n`
        );

        await run(
          process.execPath,
          [
            join(packageRoot, 'node_modules/tsdown/dist/run.mjs'),
            consumerEntry,
            '--no-config',
            '--format',
            'esm',
            '--out-dir',
            consumerOutputDirectory,
            '--logLevel',
            'silent',
          ],
          { cwd: fixtureDirectory }
        );

        const bundledFile = readdirSync(consumerOutputDirectory).find((file) =>
          file.endsWith('.mjs')
        );
        expect(bundledFile).toBeDefined();
        const bundledSource = readFileSync(
          join(consumerOutputDirectory, bundledFile!),
          'utf8'
        );
        expect(bundledSource).not.toContain('gt-i18n/internal/string');
        if (exportName === 'msg') {
          expect(bundledSource).not.toContain('from "vue"');
        }
        expect(bundledSource).not.toContain('defineComponent');
        expect(bundledSource).not.toContain('translateVueChildren');
        expect(bundledSource).not.toContain('gt-vue-raw-t-children');
        expect(bundledSource).not.toMatch(
          /(?:from\s*|import\s*)["']generaltranslation["']/
        );
        expect(bundledSource).not.toContain('addRuntimeCredentials');
        expect(bundledSource).not.toContain('spaRuntime');
        // External-only consumers keep the tree-shaken HTML_CONTENT_PROPS
        // import as a bare side-effect import; nothing else may reach format.
        expect(
          bundledSource.replace('import "@generaltranslation/format";', '')
        ).not.toMatch(/["']@generaltranslation\/format["']/);
        expect(bundledSource).not.toContain(
          'The browser SPA runtime is not initialized'
        );
        expect(bundledSource).not.toContain(
          'initializeGTSPA() cannot run in a server-rendered environment'
        );
        expect(bundledSource).not.toContain(
          't() cannot run in a server-rendered environment'
        );
      }
    } finally {
      rmSync(fixtureDirectory, { force: true, recursive: true });
    }
  }, 30_000);
});
