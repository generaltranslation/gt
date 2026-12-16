import type { MessagePlainValue } from '@generaltranslation/icu';
import { formatIcu as _formatIcu } from '@generaltranslation/icu/parser';
import { hostLocale } from '../utils/hostLocale';
import { hostTimeZone } from '../utils/hostTimeZone';

/**
 * Formats an ICU string for the string API, which is all that still renders
 * one. Exported from the internal entry only: a caller with an ICU string
 * imports `formatIcu` from `@generaltranslation/icu/parser`.
 *
 * @example
 * formatIcu('Hello {name}', { values: { name: 'John' } });
 * // Returns: "Hello John"
 */
export function formatIcu(
  icu: string,
  options?: {
    locales?: string | string[];
    values?: Readonly<Record<string, MessagePlainValue>>;
    timeZone?: string;
  }
): string {
  return _formatIcu(
    icu,
    options?.locales ?? hostLocale(),
    options?.values ?? {},
    { timeZone: options?.timeZone ?? hostTimeZone() }
  );
}
