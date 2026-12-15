import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Content } from '@generaltranslation/format';
import type { Hash, LocaleKey } from 'gt-i18n/internal';
import { createGtNextPluginDiagnostic } from '../../errors/diagnostics';
import type { SegmentTranslations } from '../../setup/loadSegmentTranslations';
import { segmentTranslationsPath } from '../../utils/segmentTranslationsPath';
import type { SegmentId } from '../../utils/types';
import type { HashesBySegment } from './ownership';
import { traceSegmentTranslations } from './traceSegmentTranslations';

type Translations = SegmentTranslations[SegmentId];

function sortedEntries<T>(record: Readonly<Record<string, T>>) {
  return Object.entries(record).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0
  );
}

function groupTranslations(
  translations: Translations,
  hashesBySegment: HashesBySegment
): SegmentTranslations {
  const hoisted = Object.fromEntries(sortedEntries(translations));
  const reserved = new Set(
    Object.hasOwn(hashesBySegment, 'HOISTED') ? hashesBySegment.HOISTED : []
  );
  const segments: Record<SegmentId, Translations> = Object.create(null);
  segments.HOISTED = hoisted;

  for (const [segmentId, hashes] of sortedEntries(hashesBySegment)) {
    if (segmentId === 'HOISTED') continue;
    const table: Record<Hash, Content> = Object.create(null);
    for (const hash of [...hashes].sort()) {
      if (reserved.has(hash) || !Object.hasOwn(translations, hash)) continue;
      // Read from the full catalog so multiple segments can share an entry.
      table[hash] = translations[hash]!;
      delete hoisted[hash];
    }
    segments[segmentId] = table;
  }
  return segments;
}

export function writeSegmentTranslations({
  distDir,
  locale,
  translations,
  hashesBySegment,
}: {
  distDir: string;
  locale: LocaleKey;
  translations: Translations;
  hashesBySegment: HashesBySegment;
}) {
  const file = segmentTranslationsPath(distDir, locale);
  if (!file) {
    throw new Error(
      createGtNextPluginDiagnostic({
        severity: 'Error',
        whatHappened:
          'Cannot write segment translations for this locale or distDir',
        fix: 'Set distDir and use only letters, digits, underscores and hyphens in the locale key',
      })
    );
  }

  const segments = groupTranslations(translations, hashesBySegment);
  mkdirSync(dirname(file), { recursive: true });
  const content = JSON.stringify(segments);
  writeFileSync(file, content);
  return createHash('sha256').update(content).digest('hex');
}

function readCatalog(file: string, target: string): Translations | undefined {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (
      file !== resolve(target) &&
      data &&
      typeof data === 'object' &&
      !Array.isArray(data) &&
      data.type !== 'GTJSON'
    )
      return data;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
      return undefined;
  }
  throw new Error(
    createGtNextPluginDiagnostic({
      severity: 'Error',
      whatHappened: `Cannot read the local translation catalog at ${file}`,
      fix: 'Point files.gt.output to a separate JSON file keyed by translation hash',
    })
  );
}

export function writeLocalSegmentTranslations({
  projectDir,
  distDir,
  catalog,
  locales,
  hashesBySegment,
}: {
  projectDir: string;
  distDir: string;
  catalog: string;
  locales: readonly LocaleKey[];
  hashesBySegment: HashesBySegment;
}) {
  const catalogs = new Map<string, string>();
  for (const locale of locales) {
    const target = segmentTranslationsPath(distDir, locale);
    if (!target) continue;
    const file = resolve(projectDir, catalog.replaceAll('[locale]', locale));
    const translations = readCatalog(file, target);
    if (!translations) {
      rmSync(target, { force: true });
      continue;
    }
    const hash = writeSegmentTranslations({
      distDir,
      locale,
      translations,
      hashesBySegment,
    });
    catalogs.set(target, hash);
  }
  traceSegmentTranslations(distDir, catalogs);
}
