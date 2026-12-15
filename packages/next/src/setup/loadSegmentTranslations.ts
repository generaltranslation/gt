import type { Content } from '@generaltranslation/format';
import type { Hash, LocaleKey } from 'gt-i18n/internal';
import { createGtNextDiagnostic } from '../errors/diagnostics';
import { segmentTranslationsPath } from '../utils/segmentTranslationsPath';
import type { SegmentId } from '../utils/types';

export type SegmentTranslations = Readonly<
  Record<SegmentId, Readonly<Record<Hash, Content>>>
>;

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

    const { readFile } = await import('node:fs/promises');
    try {
      return JSON.parse(await readFile(file, 'utf8'));
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
        return undefined;
      throw new Error(
        createGtNextDiagnostic({
          severity: 'Error',
          whatHappened: `Could not load segment translations from ${file}`,
          fix: 'Check that the file is readable and contains valid JSON',
        })
      );
    }
  }
}
