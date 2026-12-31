import { resolve } from 'node:path';
import { build } from 'vite';
import { commandError } from './diagnostic.ts';

const dir = process.argv[2];
if (!dir)
  throw await commandError(
    'The report command needs an output directory',
    'Run pnpm --filter gt-bundle-analysis run report <output-directory>'
  );
const url = URL.parse(process.env.BUNDLE_DATA_ORIGIN ?? '');
if (!url || url.protocol !== 'https:' || url.href !== url.origin + '/') {
  throw await commandError(
    'The viewer needs a valid BUNDLE_DATA_ORIGIN',
    'Set BUNDLE_DATA_ORIGIN to the HTTPS origin serving the reports, without a path, credentials or query'
  );
}

await build({
  root: 'viewer',
  configFile: false,
  define: { 'import.meta.env.BUNDLE_DATA_ORIGIN': JSON.stringify(url.origin) },
  build: { outDir: resolve(dir), emptyOutDir: false },
});
