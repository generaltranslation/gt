import type { Content } from '@generaltranslation/format';
import type { Hash, LocaleKey } from 'gt-i18n/internal';
import { createGtNextDiagnostic } from '../errors/diagnostics';
import { segmentTranslationsPath } from '../utils/segmentTranslationsPath';
import type { SegmentId } from '../utils/types';

export type SegmentTranslations = Readonly<
  Record<SegmentId, Readonly<Record<Hash, Content>>>
>;

function isTable(value: unknown) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export async function loadSegmentTranslations(
  locale: LocaleKey
): Promise<SegmentTranslations | undefined> {
  // Next replaces NEXT_RUNTIME at compile time, keeping the Node reader out of Edge.
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const file = segmentTranslationsPath(
      process.env._GENERALTRANSLATION_DIST_DIR,
      locale
    );
    if (!file) return undefined;

    try {
      const { readFile } = await import('node:fs/promises');
      const segments = JSON.parse(await readFile(file, 'utf8'));
      if (isTable(segments) && Object.values(segments).every(isTable))
        return segments;
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
        return undefined;
    }

    console.warn(
      createGtNextDiagnostic({
        severity: 'Warning',
        whatHappened: `Could not read segment tables from ${file}. HOISTED will use the locale's translations`,
        fix: 'Check that the file is readable and contains a JSON object of translation tables',
      })
    );
  }
}
