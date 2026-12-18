import { formatCutoff as formatLocaleCutoff } from 'generaltranslation/internal';

/**
 * Cuts a message to `maxChars`, with the terminator of its locale: a French
 * ellipsis has a space before it, a Chinese one is twice as long.
 */
export function formatCutoff(
  value: string,
  maxChars: number | undefined,
  locale: string
): string {
  if (maxChars === undefined) return value;
  return formatLocaleCutoff(value, { locales: locale, maxChars });
}
