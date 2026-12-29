import { readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { generateApp } from './lib/generate-app.mjs';
import {
  parseOverrides,
  profileNames,
  resolveProfile,
} from './lib/profiles.mjs';

const scaleDir = dirname(fileURLToPath(import.meta.url));
const checkoutDir = resolve(scaleDir, '../..');
const PRESERVED = new Set(['node_modules']);

const usage = `Usage: node benchmarks/scale/generate.mjs --profile <${profileNames.join('|')}>
  [--seed 1] [--out benchmarks/scale/.generated/<profile>] [--set key=value ...]
  [--cli <path to gt main.js>] [--gt-next <dependency spec>] [--no-translations]
  [--force-out]`;

function isInside(parent, child) {
  const path = relative(parent, child);
  return path !== '' && !path.startsWith('..') && !isAbsolute(path);
}

const safeRoots = [
  join(scaleDir, '.generated'),
  join(scaleDir, '.work'),
  tmpdir(),
  '/tmp',
  '/private/tmp',
];

async function exists(path) {
  try {
    return await stat(path);
  } catch {
    return null;
  }
}

async function clearOutDir(outDir, force) {
  if (!force && !safeRoots.some((root) => isInside(root, outDir))) {
    throw new Error(
      `Refusing to write to ${outDir}: it is not inside benchmarks/scale/.generated, benchmarks/scale/.work or a temp directory. Pass --force-out to override.`
    );
  }
  const info = await exists(outDir);
  if (!info) return;
  if (!info.isDirectory()) throw new Error(`${outDir} is not a directory.`);
  const names = await readdir(outDir);
  const generated = names.includes('bench-manifest.json');
  if (!force && !generated && names.some((name) => !PRESERVED.has(name))) {
    throw new Error(
      `Refusing to clear ${outDir}: it is not empty and has no bench-manifest.json. Pass --force-out to override.`
    );
  }
  await Promise.all(
    names
      .filter((name) => !PRESERVED.has(name))
      .map((name) => rm(join(outDir, name), { recursive: true, force: true }))
  );
}

const log = (line) => process.stdout.write(`${line}\n`);

async function main() {
  const { values } = parseArgs({
    options: {
      profile: { type: 'string' },
      seed: { type: 'string', default: '1' },
      out: { type: 'string' },
      set: { type: 'string', multiple: true, default: [] },
      cli: {
        type: 'string',
        default: join(checkoutDir, 'packages/javascript/cli/dist/main.js'),
      },
      'gt-next': { type: 'string' },
      'no-translations': { type: 'boolean', default: false },
      'force-out': { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help || !values.profile) {
    log(usage);
    process.exitCode = values.help ? 0 : 1;
    return;
  }

  const profile = resolveProfile(values.profile, parseOverrides(values.set));
  const seed = Number(values.seed);
  if (!Number.isInteger(seed)) throw new Error(`--seed must be an integer.`);
  const outDir = resolve(
    values.out ?? join(scaleDir, '.generated', profile.name)
  );
  const gtNextVersion =
    values['gt-next'] ??
    JSON.parse(
      await readFile(
        join(checkoutDir, 'packages/javascript/next/package.json'),
        'utf8'
      )
    ).version;

  const started = performance.now();
  await clearOutDir(outDir, values['force-out']);
  const manifest = await generateApp({ profile, seed, outDir, gtNextVersion });
  const generatedAt = performance.now();
  log(`Generated ${profile.name} app (seed ${seed}) in ${outDir}`);
  for (const [name, value] of Object.entries(manifest.counts)) {
    log(`  ${name.padEnd(18)} ${value}`);
  }
  log(`Routes: ${JSON.stringify(manifest.routes)}`);
  log(`App generation: ${((generatedAt - started) / 1000).toFixed(2)}s`);

  if (values['no-translations']) return;
  const { generateTranslations } = await import('./lib/translations.mjs');
  const translations = await generateTranslations({
    appDir: outDir,
    cliPath: resolve(values.cli),
    log,
  });
  log(
    `Translations: ${translations.entries} entries, ${translations.sourceBytes} source bytes, ${Object.keys(translations.pseudo).length} pseudo locales in ${((performance.now() - generatedAt) / 1000).toFixed(2)}s`
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
