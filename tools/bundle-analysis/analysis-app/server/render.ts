import { resolve } from 'node:path';
import { build } from 'vite';

const dir = process.argv[2];
if (!dir) throw new Error('Pass an output directory');
const url = URL.parse(process.env.BUNDLE_DATA_ORIGIN ?? '');
if (!url || url.protocol !== 'https:' || url.href !== url.origin + '/') {
  const { createDiagnosticMessage } =
    await import('generaltranslation/diagnostics');
  throw new Error(
    createDiagnosticMessage({
      source: 'gt-bundle-analysis',
      severity: 'Error',
      whatHappened: 'The viewer needs a valid BUNDLE_DATA_ORIGIN',
      fix: 'Set BUNDLE_DATA_ORIGIN to the HTTPS origin serving the reports, without a path, credentials or query',
    })
  );
}

await build({
  root: 'viewer',
  configFile: false,
  define: { 'import.meta.env.BUNDLE_DATA_ORIGIN': JSON.stringify(url.origin) },
  build: { outDir: resolve(dir), emptyOutDir: false },
});
