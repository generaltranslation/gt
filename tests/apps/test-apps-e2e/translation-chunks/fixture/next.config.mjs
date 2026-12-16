import { withGTConfig } from 'gt-next/config';
import { withTranslationChunks } from 'gt-next/experimental/config';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

export default withTranslationChunks(
  withGTConfig(
    {
      turbopack: { root: process.env.FIXTURE_ROOT },
      experimental: { cpus: 2, turbopackFileSystemCacheForBuild: true },
    },
    {
      config: require.resolve('./gt.config.json'),
      getLocalePath: './getLocale.js',
      compilerOptions: { type: 'none', compileTimeHash: false },
    }
  ),
  {
    root: import.meta.dirname,
    manifestPath: 'manifest.json',
    sourceDirs: ['app', 'cards/src'],
    segments: ['app/layout', 'app/page', 'app/other/page'],
    catalogs: require('./catalogs.json'),
  }
);
