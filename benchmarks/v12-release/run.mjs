import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRunnerArgs } from './lib/args.mjs';
import { ensureInstalls } from './lib/install.mjs';
import { renderMarkdownReport } from './lib/stats.mjs';
import { runUseGtTrack } from './lib/tracks/usegt-t.mjs';
import { runTComponentTrack } from './lib/tracks/t-component.mjs';
import { runSsrMixedTrack } from './lib/tracks/ssr-mixed.mjs';
import { runSplitSpaTrack } from './lib/tracks/split-spa.mjs';
import { runClientSpaTrack } from './lib/tracks/client-spa.mjs';
import { runBundlesTrack } from './lib/tracks/bundles.mjs';
import { runCliTrack } from './lib/tracks/cli.mjs';

const BENCH_ROOT = path.dirname(fileURLToPath(import.meta.url));

const ALL_TRACKS = {
  'usegt-t': { run: runUseGtTrack, needsBrowser: true },
  't-component': { run: runTComponentTrack, needsBrowser: true },
  'ssr-mixed': { run: runSsrMixedTrack, needsBrowser: false },
  'split-spa': { run: runSplitSpaTrack, needsBrowser: true },
  'client-spa': { run: runClientSpaTrack, needsBrowser: true },
  bundles: { run: runBundlesTrack, needsBrowser: false },
  cli: { run: runCliTrack, needsBrowser: false },
};

const args = parseRunnerArgs(process.argv.slice(2), Object.keys(ALL_TRACKS));
const selectedNames = args.selectedNames;

const workDir = path.resolve(args.workDir || path.join(BENCH_ROOT, '.work'));
const outDir = path.resolve(args.out || path.join(BENCH_ROOT, 'results'));
fs.mkdirSync(workDir, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });

const needBrowser =
  !args.noBrowser &&
  selectedNames.some((name) => ALL_TRACKS[name].needsBrowser);

const log = (msg) => process.stdout.write(`${msg}\n`);

log(`[v12-release] tracks=${selectedNames.join(',')} workDir=${workDir}`);
const installs = ensureInstalls(workDir, {
  stableVersion: args.stableVersion,
  stableCompilerVersion: args.stableCompilerVersion,
  stableCliVersion: args.stableCliVersion,
  v12Version: args.v12Version,
  v12CompilerVersion: args.v12CompilerVersion,
  v12CliVersion: args.v12CliVersion,
  needBrowser,
});

const ctx = {
  workDir,
  stableDir: installs.stableDir,
  v12Dir: installs.v12Dir,
  playwrightDir: installs.playwrightDir,
  versions: installs.versions,
  rounds: args.rounds,
  browserRounds: args.browserRounds,
  cliRounds: args.cliRounds,
  cliSizes: args.cliSizes,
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
