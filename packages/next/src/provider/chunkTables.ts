import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { TranslationsSnapshot } from '@generaltranslation/react-core/pure';
import { createGtNextDiagnostic } from '../errors/diagnostics';

type Tables = { tables: TranslationsSnapshot; imports: Record<string, string> };

// The index can change between requests, but each build's content-addressed tables are immutable.
const recent = new Map<string, Tables>();
const inFlight = new Map<string, Promise<Tables>>();
const maxTables = 4;

async function readJson(file: string, digest?: string) {
  try {
    const bytes = await readFile(file);
    if (
      !digest ||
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

export async function readChunkTables(
  index: string,
  locale: string
): Promise<Tables | undefined> {
  const locales: Record<string, string> = await readJson(index);
  if (!Object.hasOwn(locales, locale)) return;
  const digest = locales[locale];
  if (typeof digest !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(digest)) return;
  const file = join(dirname(index), 'gt-chunks', digest + '.json');
  const cached = recent.get(file);
  if (cached) {
    recent.delete(file);
    recent.set(file, cached);
    return cached;
  }
  const pending = inFlight.get(file);
  if (pending) return pending;
  const load: Promise<Tables> = readJson(file, digest);
  inFlight.set(file, load);
  try {
    const data = await load;
    recent.set(file, data);
    // The oldest entry exists when the map exceeds its limit.
    if (recent.size > maxTables) recent.delete(recent.keys().next().value!);
    return data;
  } finally {
    inFlight.delete(file);
  }
}
