import {
  getI18nConfig,
  isI18nConfigInitialized,
} from '../i18n-config/singleton-operations';
import { formatIcu } from 'generaltranslation/internal';

/**
 * Given an encoded message and variables, formats the message.
 * Throws if the message cannot be formatted.
 * @param encodedMsg
 * @param variables
 * @returns
 */
export function formatMessage(
  encodedMsg: string,
  variables: Record<string, string>,
  locale?: string
): string {
  // Formatting also works before initializeGT().
  if (!isI18nConfigInitialized()) {
    return formatIcu(encodedMsg, { values: variables, locales: locale });
  }
  const config = getI18nConfig();
  return formatIcu(encodedMsg, {
    values: variables,
    // The custom mapping keeps app aliases from reaching Intl as language codes.
    locales: config.resolveCanonicalLocale(locale ?? config.getDefaultLocale()),
    timeZone: config.timeZone,
  });
}
