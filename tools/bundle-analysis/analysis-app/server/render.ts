import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'vite';
import { compare, type Comparison } from '../shared/comparison.ts';
import { readSnapshot } from './snapshot.ts';
import { diagram } from './comment.ts';

const [dir, baseFile, headFile, basePackages] = process.argv.slice(2);
if (!dir) throw new Error('Pass an output directory');
let comparison: Comparison | undefined;
let origin = '';
mkdirSync(dir, { recursive: true });
if (baseFile && headFile) {
  comparison = {
    base: readSnapshot(baseFile, basePackages),
    head: readSnapshot(headFile),
  };
  const rows = compare(comparison.base, comparison.head);
  assert(
    rows.some((r) => r.kind === 'client'),
    'No browser comparison'
  );
  writeFileSync(join(dir, 'diagram.md'), diagram(rows));
} else {
  const url = URL.parse(process.env.BUNDLE_DATA_ORIGIN ?? '');
  if (
    !url ||
    url.protocol !== 'https:' ||
    url.href !== url.origin + '/' ||
    baseFile
  ) {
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
  origin = url.origin;
}

const result = await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    write: false,
    lib: { entry: 'src/report.tsx', formats: ['iife'], name: 'BundleReport' },
  },
});
const files = [result]
  .flat()
  .flatMap((output) => ('output' in output ? output.output : []));
const code = files.find((f) => f.type === 'chunk');
const styles = files.find(
  (f) => f.type === 'asset' && f.fileName.endsWith('.css')
);
assert(
  code?.type === 'chunk' && styles?.type === 'asset' && files.length === 2
);
// The downloaded report must open offline without loading even the brand font.
const css = String(styles.source).replace(/@import[^;]+;/g, '');
const data = comparison ? JSON.stringify(comparison) : '';
const html = `<!doctype html><html lang="en" data-origin="${origin}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>GT bundle changes</title><style>${css}</style></head>
<body><div id="root">Loading bundle comparison…</div>
${data ? `<script type="application/json" id="report">${data.replaceAll('<', '\\u003c')}</script>` : ''}
<script>${code.code.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
writeFileSync(join(dir, 'index.html'), html);
if (comparison) writeFileSync(join(dir, 'report.json'), data);
