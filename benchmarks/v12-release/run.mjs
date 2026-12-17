import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { ensureInstalls } from './lib/install.mjs';
import { renderMarkdownReport } from './lib/stats.mjs';
import { runUseGtTrack } from './lib/tracks/usegt-t.mjs';
import { runTComponentTrack } from './lib/tracks/t-component.mjs';
import { runSsrMixedTrack } from './lib/tracks/ssr-mixed.mjs';
import { runClientSpaTrack } from './lib/tracks/client-spa.mjs';
import { runBundlesTrack } from './lib/tracks/bundles.mjs';
import { runCliTrack } from './lib/tracks/cli.mjs';

const BENCH_ROOT = path.dirname(fileURLToPath(import.meta.url));

const ALL_TRACKS = {
  'usegt-t': { run: runUseGtTrack, needsBrowser: true },
  't-component': { run: runTComponentTrack, needsBrowser: true },
  'ssr-mixed': { run: runSsrMixedTrack, needsBrowser: false },
  'client-spa': { run: runClientSpaTrack, needsBrowser: true },
  bundles: { run: runBundlesTrack, needsBrowser: false },
  cli: { run: runCliTrack, needsBrowser: false },
};

const { values } = parseArgs({
  options: {
    only: { type: 'string' },
    stable: { type: 'string' },
    v12: { type: 'string' },
    rounds: { type: 'string', default: '6' },
    'browser-rounds': { type: 'string', default: '8' },
    'cli-rounds': { type: 'string', default: '5' },
    'cli-sizes': { type: 'string', default: '1500,6000' },
    'no-browser': { type: 'boolean', default: false },
    'work-dir': { type: 'string' },
    out: { type: 'string' },
  },
});

const selectedNames = values.only
  ? values.only
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  : Object.keys(ALL_TRACKS);

for (const name of selectedNames) {
  if (!(name in ALL_TRACKS)) {
    throw new Error(
      `Unknown track "${name}". Valid tracks: ${Object.keys(ALL_TRACKS).join(', ')}`
    );
  }
}

const workDir = path.resolve(
  values['work-dir'] || path.join(BENCH_ROOT, '.work')
);
const outDir = path.resolve(values.out || path.join(BENCH_ROOT, 'results'));
fs.mkdirSync(workDir, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });

const needBrowser =
  !values['no-browser'] &&
  selectedNames.some((name) => ALL_TRACKS[name].needsBrowser);

const log = (msg) => process.stdout.write(`${msg}\n`);

log(`[v12-release] tracks=${selectedNames.join(',')} workDir=${workDir}`);
const installs = ensureInstalls(workDir, {
  stableVersion: values.stable,
  v12Version: values.v12,
  needBrowser,
});

const ctx = {
  workDir,
  stableDir: installs.stableDir,
  v12Dir: installs.v12Dir,
  playwrightDir: installs.playwrightDir,
  versions: installs.versions,
  rounds: Number(values.rounds),
  browserRounds: Number(values['browser-rounds']),
  cliRounds: Number(values['cli-rounds']),
  cliSizes: values['cli-sizes']
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0),
};

const tracks = [];
for (const name of selectedNames) {
  log(`\n[v12-release] === running track: ${name} ===`);
  const t0 = Date.now();
  const result = await ALL_TRACKS[name].run(ctx);
  tracks.push(result);
  fs.writeFileSync(
    path.join(outDir, `${name}.json`),
    JSON.stringify(result, null, 2) + '\n'
  );
  log(
    `[v12-release] finished ${name} in ${((Date.now() - t0) / 1000).toFixed(1)}s`
  );
}

const cpus = os.cpus();
const report = {
  measuredAt: new Date().toISOString(),
  machine: `${cpus[0]?.model || 'unknown'}, ${cpus.length} cores, ${process.platform} (${os.release()}), Node ${process.version}`,
  versions: installs.versions,
  tracks,
};

const jsonPath = path.join(outDir, 'results.json');
const mdPath = path.join(outDir, 'report.md');
fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2) + '\n');
const md = renderMarkdownReport(report);
fs.writeFileSync(mdPath, md + '\n');

log(`\n[v12-release] wrote:\n  ${jsonPath}\n  ${mdPath}\n`);
log(md);
