import type { LocaleKey } from 'gt-i18n/internal';

export function segmentTranslationsPath(
  distDir: string | undefined,
  locale: LocaleKey
) {
  if (!distDir || !/^[a-zA-Z0-9_-]+$/.test(locale)) return undefined;
  return `${distDir}/server/segments.${locale}.json`;
}
