import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Content } from '@generaltranslation/format';
import type { Hash, LocaleKey } from 'gt-i18n/internal';
import { createGtNextPluginDiagnostic } from '../../errors/diagnostics';
import type { SegmentTranslations } from '../../setup/loadSegmentTranslations';
import { segmentTranslationsPath } from '../../utils/segmentTranslationsPath';
import type { SegmentId } from '../../utils/types';

type Translations = SegmentTranslations[SegmentId];
type HashesBySegment = Readonly<Record<SegmentId, readonly Hash[]>>;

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
}): void {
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
  writeFileSync(file, JSON.stringify(segments));
}
