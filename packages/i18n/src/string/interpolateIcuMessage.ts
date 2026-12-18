import { formatIcu } from 'generaltranslation/internal';
import { RESERVED_NAME_PREFIX } from '@generaltranslation/icu/internal';
import { extractVariables } from './extractVariables';
import { formatCutoff } from './formatCutoff';
import { logger } from '../logs/logger';
import { createInterpolationFailureMessage } from './messages';
import type { InterpolationOptions } from './interpolateMessage';

/**
 * Applies string interpolation and cutoff formatting in `locale`, a resolved
 * code. If interpolation fails, returns `fallback(locale)` or else the
 * original message.
 */
export function interpolateIcuMessage(
  encodedMsg: string,
  options: InterpolationOptions,
  locale: string,
  timeZone: string | undefined,
  fallback?: (locale: string) => string
): string {
  try {
    const interpolatedMessage = formatIcu(encodedMsg, {
      values: {
        ...extractVariables(options),
        [RESERVED_NAME_PREFIX]: 'other',
      },
      locales: locale,
      timeZone,
    });
    return formatCutoff(interpolatedMessage, options.$maxChars, locale);
  } catch {
    logger.warn(createInterpolationFailureMessage(encodedMsg));
    if (fallback) return fallback(locale);
    return formatCutoff(encodedMsg, options.$maxChars, locale);
  }
}
