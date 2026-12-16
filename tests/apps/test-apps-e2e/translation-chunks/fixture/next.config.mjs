import { withGTConfig } from 'gt-next/config';
import { withTranslationChunks } from 'gt-next/experimental/config';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { catalogs, records, server } = require('./inventory.json');
const client = (file, code) =>
  records.filter(({ marker }) => code.includes(marker));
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
    segments: ['app/layout', 'app/page', 'app/other/page'],
    catalogs,
    inventory: { client, server },
  }
);
