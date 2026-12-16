import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  createPseudoCatalogSerializer,
  pseudoLocalizeContent,
} from './pseudo-localize.mjs';

const DEFAULT_OUTPUT = 'public/_gt/[locale].json';
const CLI_PROBLEM_LINE = /\] (WARN|ERROR):|syntax errors|could not be parsed/;

/**
 * Runs `gt generate` in `appDir`, writes a pseudo-localized catalog for every
 * non-default locale, and records the result in the app's manifest.
 */
export async function generateTranslations({
  appDir,
  cliPath,
  log = () => {},
}) {
  const manifestPath = path.join(appDir, 'bench-manifest.json');
  const manifest = await readJson(manifestPath);
  const config = await readJson(path.join(appDir, 'gt.config.json'));
  const defaultLocale = config.defaultLocale;
  const locales = (config.locales ?? []).filter(
    (locale) => locale !== defaultLocale
  );
  const output = config.files?.gt?.output ?? DEFAULT_OUTPUT;
  if (!output.includes('[locale]')) {
    throw new Error(
      `gt.config.json files.gt.output must contain [locale]: ${output}`
    );
  }
  const localePath = (locale) =>
    path.join(appDir, output.replaceAll('[locale]', locale));

  let started = performance.now();
  await runGenerate(appDir, cliPath);
  log(`gt generate: ${formatMs(performance.now() - started)}`);

  started = performance.now();
  const sourcePath = localePath(defaultLocale);
  const sourceText = await fs.readFile(sourcePath, 'utf8');
  const catalog = JSON.parse(sourceText);
  const entries = Object.keys(catalog).length;
  if (entries === 0) {
    throw new Error(`gt generate found no messages: ${sourcePath} is empty`);
  }

  const serialize = createPseudoCatalogSerializer(catalog);
  let outputBytes = 0;
  for (const locale of locales) {
    const json = serialize(locale);
    outputBytes += Buffer.byteLength(json);
    await fs.writeFile(localePath(locale), json);
  }

  const canaries = Object.entries(manifest.canaries ?? {}).map(
    ([name, text]) => [name, text, findContent(catalog, text)]
  );
  const pseudo = {};
  for (const locale of locales) {
    pseudo[locale] = {};
    for (const [name, text, content] of canaries) {
      pseudo[locale][name] = pseudoCanary(content, text, locale);
    }
  }

  const translations = {
    entries,
    sourceBytes: Buffer.byteLength(sourceText),
    pseudo,
  };
  manifest.translations = translations;
  await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  log(
    `pseudo-localized ${entries} entries into ${locales.length} locales ` +
      `(${(outputBytes / 1024 / 1024).toFixed(1)} MiB) in ` +
      formatMs(performance.now() - started)
  );
  return translations;
}

function findContent(catalog, text) {
  for (const content of Object.values(catalog)) {
    if (pseudoCanary(content, text, '') !== undefined) return content;
  }
  throw new Error(`Canary text not found in the source catalog: ${text}`);
}

function pseudoCanary(content, text, locale) {
  let found;
  pseudoLocalizeContent(content, locale, (source, result) => {
    if (source === text && found === undefined) found = result;
  });
  return found;
}

function runGenerate(appDir, cliPath) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliPath, 'generate'], {
      cwd: appDir,
      env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const chunks = [];
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => chunks.push(chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      const output = Buffer.concat(chunks).toString('utf8');
      if (code !== 0) {
        reject(new Error(`gt generate exited with ${code}:\n${output}`));
      } else if (CLI_PROBLEM_LINE.test(output)) {
        reject(new Error(`gt generate reported problems:\n${output}`));
      } else {
        resolve(output);
      }
    });
  });
}

async function readJson(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

function formatMs(ms) {
  return ms < 1000 ? `${ms.toFixed(0)} ms` : `${(ms / 1000).toFixed(2)} s`;
}
