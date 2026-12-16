import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { withGTConfig } from 'gt-next/config';
import { withTranslationEvidence } from 'gt-next/experimental/evidence';

const config = withGTConfig(
  {
    turbopack: {
      root: process.env.FIXTURE_ROOT,
      rules: {
        '*.jsx': { loaders: ['./check-order.cjs'] },
        '*.{js,jsx,ts,tsx,mjs,mts,cjs,cts}': {
          loaders: [
            { loader: './check-order.cjs', options: { afterJsx: true } },
          ],
        },
      },
    },
    experimental: { cpus: 2 },
  },
  {
    defaultLocale: 'en',
    locales: ['en'],
    compilerOptions: { type: 'none', compileTimeHash: false },
  }
);

export default withTranslationEvidence(config, {
  manifestPath: join(import.meta.dirname, 'manifest.json'),
  onReport({ client, server, fallback }) {
    writeFileSync(
      join(import.meta.dirname, 'report.json'),
      JSON.stringify({
        client: Object.fromEntries(client),
        server: Object.fromEntries(server),
        fallback,
      })
    );
  },
});
