import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { TranslationsSnapshot } from '@generaltranslation/react-core/pure';
import { createGtNextDiagnostic } from '../errors/diagnostics';

type Tables = { tables: TranslationsSnapshot; imports: Record<string, string> };

// The index can change between requests, but each build's content-addressed tables are immutable.
const recent = new Map<string, Tables>();
const maxTables = 4;

// An asynchronous index read can suspend even a warm render and stream the loading fallback.
function readJson(file: string, digest: string | undefined) {
  try {
    const bytes = readFileSync(file);
    if (
      digest === undefined ||
      createHash('sha256').update(bytes).digest('base64url') === digest
    )
      return JSON.parse(bytes.toString('utf8'));
  } catch {
    // JSON errors can quote translation content.
  }
  throw new Error(
    createGtNextDiagnostic({
      severity: 'Error',
      whatHappened: 'Could not read translation chunks',
      details: file,
      fix: 'Deploy the complete output of the same production build',
    })
  );
}

export function readChunkTables(
  index: string,
  locale: string
): Tables | undefined {
  const locales: Record<string, string> = readJson(index, undefined);
  if (!Object.hasOwn(locales, locale)) return;
  const digest = locales[locale];
  if (typeof digest !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(digest)) return;
  const file = join(dirname(index), 'gt-chunks', digest + '.json');
  const tables: Tables = recent.get(file) ?? readJson(file, digest);
  recent.delete(file);
  recent.set(file, tables);
  // The oldest entry exists when the map exceeds its limit.
  if (recent.size > maxTables) recent.delete(recent.keys().next().value!);
  return tables;
}
