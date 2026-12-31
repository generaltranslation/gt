import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { nextBin } from './app.mjs';
import { sampleRss, spawnTracked } from './proc.mjs';

const PHASE_PATTERNS = {
  compileMs:
    /Compiled (?:successfully|with warnings) in ([\d.]+\s*(?:ms|s|min))/,
  typescriptMs: /Finished TypeScript in ([\d.]+\s*(?:ms|s|min))/,
  collectPageDataMs: /Collecting page data[^\n]*? in ([\d.]+\s*(?:ms|s|min))/,
  staticPagesMs: /Generating static pages[^\n]*? in ([\d.]+\s*(?:ms|s|min))/,
  finalizeMs: /Finalizing page optimization[^\n]*? in ([\d.]+\s*(?:ms|s|min))/,
};

export function parseDuration(text) {
  const match = /^([\d.]+)\s*(ms|s|min)$/.exec(text.trim());
  if (!match) return undefined;
  const value = Number(match[1]);
  return match[2] === 'ms'
    ? value
    : match[2] === 's'
      ? value * 1000
      : value * 60000;
}

export function parseBuildPhases(output) {
  const phases = {};
  for (const [name, pattern] of Object.entries(PHASE_PATTERNS)) {
    const match = pattern.exec(output);
    if (match) phases[name] = parseDuration(match[1]);
  }
  return phases;
}

export async function measureBuild(appDir, logFile) {
  rmSync(join(appDir, '.next'), { recursive: true, force: true });
  const start = performance.now();
  const handle = spawnTracked(process.execPath, [nextBin(appDir), 'build'], {
    cwd: appDir,
    env: {
      NEXT_TELEMETRY_DISABLED: '1',
      NODE_ENV: 'production',
      NO_COLOR: '1',
    },
    logFile,
  });
  const sampler = sampleRss([handle.pid], 250);
  const { code, signal } = await handle.exited;
  const wallMs = performance.now() - start;
  const { peaks } = await sampler.stop();
  const { stdout, stderr } = handle.output();
  if (code !== 0) {
    throw new Error(
      `next build failed (${signal ?? `exit ${code}`}) in ${appDir}\n${`${stdout}\n${stderr}`.trim().split('\n').slice(-30).join('\n')}\nFull log: ${logFile}`
    );
  }
  return {
    wallMs,
    peakRssBytes: peaks[0],
    phases: parseBuildPhases(`${stdout}\n${stderr}`),
  };
}
