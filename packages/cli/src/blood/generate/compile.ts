import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  createDiagnosticMessage,
  formatDiagnosticErrorDetails,
} from 'generaltranslation/diagnostics';
import { logErrorAndExit } from '../../console/logging.js';
import { logger } from '../../console/logger.js';
import { resolveLocaleFiles } from '../../fs/config/parseFilesConfig.js';
import type { Settings } from '../../types/index.js';
import { bloodSourcePlan } from '../parse/manifest.js';
import { chooseLocales, distribution } from './distribution.js';
import { readBloodMessages } from '../parse/readBloodMessages.js';
import { BloodSourceError } from '../parse/tokens.js';
import { generateCatalog, header, type Catalogs } from './catalog.js';

function readCatalog(file: string): Record<string, unknown> {
  if (!fs.existsSync(file)) return {};
  let catalog: unknown;
  try {
    catalog = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(
      `Cannot read ${file}. Check that the file contains valid JSON`,
      { cause: error }
    );
  }
  if (
    !catalog ||
    typeof catalog !== 'object' ||
    Array.isArray(catalog) ||
    ('type' in catalog && catalog.type === 'GTJSON')
  ) {
    throw new Error(`Expected a JSON object with message hashes in ${file}`);
  }
  return catalog as Record<string, unknown>;
}

// Git on Windows can check out generated files with CRLF line endings.
function readGenerated(file: string) {
  return fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
}

function isGenerated(content: string) {
  return content.startsWith(header + '\n');
}

export function writeCatalog(file: string, content: string, check: boolean) {
  if (fs.existsSync(file)) {
    const current = readGenerated(file);
    if (current === content) return false;
    if (!isGenerated(current))
      throw new Error(`Refusing to overwrite a handwritten file at ${file}`);
  }
  if (check) throw new Error(`${file} is out of date. Run gt blood`);
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temp, content, { flag: 'wx' });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  return true;
}

export async function compileBlood(
  settings: Settings,
  { check = false, strict = false, watch = false } = {}
) {
  try {
    const patterns = settings.files.placeholderPaths;
    if (!patterns.gt?.includes('[locale]'))
      throw new Error(
        'Set files.gt.output to a local path that includes [locale]'
      );
    const plan = bloodSourcePlan();
    const messages = await readBloodMessages(settings.src, plan);
    if (!messages.length)
      throw new Error('No Blood messages found. Check src in gt.config.json');
    const catalogs: Catalogs = new Map();
    const packs = distribution(messages, settings.blood);
    for (const locale of chooseLocales(settings)) {
      const file = resolveLocaleFiles(patterns, locale).gt!;
      catalogs.set(locale, readCatalog(file));
    }
    const content = generateCatalog(
      messages,
      settings.defaultLocale,
      catalogs,
      strict,
      settings.customMapping,
      packs
    );
    const file = path.join(plan.root, 'gt_generated.blood');
    if (packs) {
      // Preflight the module before writing any resources. Each generated module
      // explicitly verifies its expected resources before using them.
      if (fs.existsSync(file) && !isGenerated(readGenerated(file)))
        throw new Error(`Refusing to overwrite a handwritten file at ${file}`);
      packs.builder.write(check);
    }
    const changed = writeCatalog(file, content, check);
    logger.step(
      changed
        ? 'Generated gt_generated.blood'
        : 'gt_generated.blood is up to date.'
    );
  } catch (error) {
    const diagnostic =
      error instanceof BloodSourceError
        ? error.message
        : createDiagnosticMessage({
            source: 'gt blood',
            severity: 'Error',
            whatHappened: 'Could not build the Blood translations',
            details: [formatDiagnosticErrorDetails(error) ?? String(error)],
            fix: 'Check the source declarations and downloaded messages, then run gt blood',
          });
    if (watch) logger.error(diagnostic);
    else logErrorAndExit(diagnostic);
  }
}
