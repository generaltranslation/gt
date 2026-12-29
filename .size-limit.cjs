const nodePlatform = (config) => ({ ...config, platform: 'node' });

const reactPeerIgnore = ['react', 'react-dom'];
const reactNativePeerIgnore = ['react', 'react-native'];
const nextPeerIgnore = ['next', 'react', 'react-dom', 'server-only'];
const tanstackPeerIgnore = ['@tanstack/react-start', 'react', 'react-dom'];

const entry = (name, path, limit, options = {}) => ({
  name,
  path,
  limit,
  brotli: true,
  ...options,
});

const nodeEntry = (name, path, limit, options = {}) =>
  entry(name, path, limit, {
    modifyRolldownConfig: nodePlatform,
    ...options,
  });

const core = (name, file) =>
  entry(name, `packages/javascript/core/dist/${file}.mjs`, '30 kB');

const format = (name, file) =>
  entry(name, `packages/javascript/format/dist/${file}.mjs`, '15 kB');

const icuImport = (name, file, limit) =>
  entry(
    `@generaltranslation/icu/${file} ${name}`,
    `packages/javascript/icu/dist/${file}.mjs`,
    limit,
    {
      import: name,
    }
  );

const i18n = (name, file) =>
  entry(name, `packages/javascript/i18n/dist/${file}.mjs`, '35 kB');

const reactCore = (name, file) =>
  entry(name, `packages/javascript/react-core/dist/${file}.mjs`, '48 kB', {
    ignore: ['react'],
  });

const react = (name, file, limit = '50 kB') =>
  entry(name, `packages/javascript/react/dist/${file}.mjs`, limit, {
    ignore: reactPeerIgnore,
  });

const vue = (name, file, limit) =>
  entry(name, `packages/javascript/vue/dist/${file}.mjs`, limit, {
    ignore: ['vue'],
  });

const clientImport = (dir, ignore, name, limit) =>
  entry(
    `gt-${dir} { ${name} }`,
    `packages/javascript/${dir}/dist/index.client.mjs`,
    limit,
    {
      ignore,
      import: `{ ${name} }`,
    }
  );

const reactNode = (name, file, limit = '50 kB') =>
  nodeEntry(name, `packages/javascript/react/dist/${file}.mjs`, limit, {
    ignore: reactPeerIgnore,
  });

const next = (name, file, limit = '55 kB') =>
  entry(name, `packages/javascript/next/dist/${file}.js`, limit, {
    ignore: nextPeerIgnore,
  });

const nextNode = (name, file, limit = '55 kB') =>
  nodeEntry(name, `packages/javascript/next/dist/${file}.js`, limit, {
    ignore: nextPeerIgnore,
  });

const node = (name, file, limit = '30 kB') =>
  nodeEntry(name, `packages/javascript/node/dist/${file}.mjs`, limit);

const tanstack = (name, file) =>
  entry(name, `packages/javascript/tanstack-start/dist/${file}.mjs`, '52 kB', {
    ignore: tanstackPeerIgnore,
  });

const tanstackNode = (name, file) =>
  nodeEntry(
    name,
    `packages/javascript/tanstack-start/dist/${file}.mjs`,
    '52 kB',
    {
      ignore: tanstackPeerIgnore,
    }
  );

const reactNative = (name, file, limit = '50 kB') =>
  entry(
    name,
    `packages/javascript/react-native/dist/module/${file}.js`,
    limit,
    {
      ignore: reactNativePeerIgnore,
    }
  );

const reactNativeNode = (name, file) =>
  nodeEntry(
    name,
    `packages/javascript/react-native/dist/module/${file}.js`,
    '50 kB',
    {
      ignore: reactNativePeerIgnore,
    }
  );

module.exports = [
  core('generaltranslation', 'index'),
  core('generaltranslation/api', 'api'),
  entry(
    'generaltranslation/runtime',
    'packages/javascript/core/dist/runtime.mjs',
    '10 kB'
  ),
  core('generaltranslation/id', 'id'),
  core('generaltranslation/internal', 'internal'),
  entry(
    'generaltranslation/diagnostics',
    'packages/javascript/core/dist/diagnostics.mjs',
    '1 kB'
  ),
  // Node-only: loads valibot to validate gt.config.json.
  nodeEntry(
    'generaltranslation/config-schema',
    'packages/javascript/core/dist/config-schema.mjs',
    '10 kB'
  ),

  format('@generaltranslation/format', 'index'),
  format('@generaltranslation/format/internal', 'internal'),

  entry(
    '@generaltranslation/icu { isMessageTree }',
    'packages/javascript/icu/dist/index.mjs',
    '2.05 kB',
    { import: '{ isMessageTree }' }
  ),
  // One named export each, so a check that pulls in more than it needs fails.
  // The tree check prints date fields from the chunk the parser shares, whose
  // table of parser errors a bundler keeps: 0.7 kB of this.
  icuImport('{ checkTranslation }', 'convert', '4.5 kB'),
  // At most the parser, which it needs, plus 3 kB.
  icuImport('{ checkIcuTranslation }', 'convert', '9.5 kB'),
  // Neither rule needs the parser or the checks.
  icuImport('{ getPluralCategories, isExactKey }', 'convert', '0.5 kB'),

  i18n('gt-i18n', 'index'),
  i18n('gt-i18n/internal', 'internal'),
  i18n('gt-i18n/internal/compat', 'internal-compat'),
  entry(
    '@generaltranslation/web',
    'packages/javascript/web/dist/index.mjs',
    '3 kB'
  ),
  entry(
    '@generaltranslation/web/client',
    'packages/javascript/web/dist/client.mjs',
    '0.5 kB'
  ),
  entry(
    '@generaltranslation/web/cookies',
    'packages/javascript/web/dist/cookies.mjs',
    '0.5 kB'
  ),
  entry(
    '@generaltranslation/web/server',
    'packages/javascript/web/dist/server.mjs',
    '1 kB'
  ),
  i18n('gt-i18n/internal/string', 'internal-string'),

  reactCore('@generaltranslation/react-core/pure', 'pure'),
  reactCore('@generaltranslation/react-core/hooks', 'hooks'),
  reactCore('@generaltranslation/react-core/components', 'components'),
  reactCore('@generaltranslation/react-core/components-rsc', 'components-rsc'),
  reactCore('@generaltranslation/react-core/compat', 'compat'),

  react('gt-react (client)', 'index.client', '55 kB'),
  clientImport('react', reactPeerIgnore, 'msg', '7.5 kB'),
  clientImport('react', reactPeerIgnore, 'useLocale', '1.5 kB'),
  clientImport('react', reactPeerIgnore, 'Num', '1.6 kB'),
  clientImport('react', reactPeerIgnore, 'useGT', '9 kB'),
  // Keep the runtime cache out of both the reload-on-switch SPA and the in-place provider.
  entry(
    'gt-react/spa { initializeGTSPA } + gt-react { useGT }',
    [
      'packages/javascript/react/dist/spa.mjs',
      'packages/javascript/react/dist/index.client.mjs',
    ],
    '19 kB',
    {
      ignore: reactPeerIgnore,
      import: {
        'packages/javascript/react/dist/spa.mjs': '{ initializeGTSPA }',
        'packages/javascript/react/dist/index.client.mjs': '{ useGT }',
      },
    }
  ),
  clientImport('react', reactPeerIgnore, 'GTProvider, useGT', '13 kB'),
  reactNode('gt-react (rsc)', 'index.rsc'),
  reactNode('gt-react (server)', 'index.server', '55 kB'),
  react('gt-react/compat (client)', 'compat.client'),
  reactNode('gt-react/compat (rsc)', 'compat.rsc'),
  reactNode('gt-react/compat (server)', 'compat.server'),

  // The Svelte compiler consumes the components; measure their dev-only warnings directly.
  entry(
    'gt-svelte dev warnings (production)',
    'packages/javascript/svelte/dist/runtime/warnings.js',
    '0.2 kB',
    {
      import:
        '{ warnMissingPreprocessor, warnInvalidTranslation, warnMissingProviderTranslations }',
      modifyRolldownConfig: (config) => ({
        ...config,
        transform: { define: { 'process.env.NODE_ENV': '"production"' } },
      }),
    }
  ),

  vue('gt-vue', 'index', '31 kB'),
  vue('gt-vue/spa', 'spa', '25 kB'),

  next('gt-next (client)', 'index.client', '75 kB'),
  clientImport('next', nextPeerIgnore, 'useLocale', '11 kB'),
  nextNode('gt-next (rsc)', 'index.rsc', '85 kB'),
  nextNode('gt-next (server)', 'index.server', '85 kB'),
  nextNode('gt-next/config', 'config', '300 kB'),
  nextNode('gt-next/server', 'server', '85 kB'),
  next('gt-next/compat (client)', 'compat.client', '75 kB'),
  nextNode('gt-next/compat (rsc)', 'compat.rsc', '85 kB'),
  nextNode('gt-next/compat (server)', 'compat.server', '85 kB'),
  nextNode('gt-next/compat/server', 'compat/server', '85 kB'),
  nextNode('gt-next/middleware', 'middleware', '35 kB'),
  next('gt-next/link', 'link', '65 kB'),
  nextNode('gt-next/internal/_dictionary', 'internal/_dictionary'),
  nextNode(
    'gt-next/internal/_load-translations',
    'internal/_load-translations'
  ),
  nextNode('gt-next/internal/_load-dictionary', 'internal/_load-dictionary'),
  nextNode('gt-next/internal/_getLocale', 'internal/_getLocale', '60 kB'),

  node('gt-node', 'index', '40 kB'),
  node('gt-node/compat', 'compat'),
  node('gt-node/internal', 'internal'),

  tanstack('gt-tanstack-start (client)', 'index.client'),
  clientImport('tanstack-start', tanstackPeerIgnore, 'getLocale', '1.5 kB'),
  clientImport('tanstack-start', tanstackPeerIgnore, 'msg', '7.5 kB'),
  tanstackNode('gt-tanstack-start (server)', 'index.server'),
  tanstack('gt-tanstack-start/compat (client)', 'compat.client'),
  tanstackNode('gt-tanstack-start/compat (server)', 'compat.server'),

  reactNative('gt-react-native', 'index', '52 kB'),
  reactNative('gt-react-native/compat', 'compat'),
  reactNativeNode('gt-react-native/plugin', 'plugin'),
  reactNative('gt-react-native/internal', 'internal'),
];
