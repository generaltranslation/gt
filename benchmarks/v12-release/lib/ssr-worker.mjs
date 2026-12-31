import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { MARKER } from './pseudo.mjs';

const [
  entryPath,
  locale,
  warmupStr,
  itersStr,
  expectedMarkersStr,
  expectedCanary,
] = process.argv.slice(2);

const warmup = Number(warmupStr);
const iters = Number(itersStr);
const expectedMarkers = Number(expectedMarkersStr);

const tImport0 = performance.now();
const mod = await import(pathToFileURL(entryPath).href);
const importMs = performance.now() - tImport0;

const tFirst0 = performance.now();
const firstHtml = await mod.renderPage(locale);
const firstMs = performance.now() - tFirst0;

const markerCount = firstHtml.split(MARKER).length - 1;
if (locale === 'fr') {
  if (markerCount !== expectedMarkers) {
    throw new Error(
      `Expected ${expectedMarkers} "${MARKER}" markers in fr HTML, got ${markerCount} (${entryPath})`
    );
  }
} else if (markerCount !== 0) {
  throw new Error(
    `Expected 0 "${MARKER}" markers in en HTML, got ${markerCount} (${entryPath})`
  );
}
if (expectedCanary && !firstHtml.includes(expectedCanary)) {
  throw new Error(`Canary "${expectedCanary}" missing in ${locale} HTML`);
}

for (let i = 0; i < warmup; i++) {
  await mod.renderPage(locale);
}

const times = [];
for (let i = 0; i < iters; i++) {
  const t0 = performance.now();
  await mod.renderPage(locale);
  times.push(performance.now() - t0);
}

times.sort((a, b) => a - b);
const mid = Math.floor(iters / 2);
const warmMedianMs =
  iters % 2 === 1 ? times[mid] : (times[mid - 1] + times[mid]) / 2;
const warmP95Ms = times[Math.min(iters - 1, Math.ceil(0.95 * iters) - 1)];
const htmlHash = crypto
  .createHash('md5')
  .update(firstHtml)
  .digest('hex')
  .slice(0, 12);

process.stdout.write(
  JSON.stringify({
    importMs,
    firstMs,
    warmMedianMs,
    warmP95Ms,
    htmlLen: firstHtml.length,
    htmlHash,
    markerCount,
  }) + '\n'
);
