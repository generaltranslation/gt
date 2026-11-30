import type { StringFormat } from '@generaltranslation/format/types';
import logger from '../../logs/logger';
import { createInterpolationFailureMessage } from './messages';
import {
  getActiveI18nConfig,
  isI18nConfigInitialized,
} from '../../i18n-config/singleton-operations';
import { formatMessage as formatUnconfiguredMessage } from '@generaltranslation/format';
import type { I18nConfig } from '../../i18n-config/I18nConfig';

/**
 * Given an encoded message and variables, formats the message.
 * On error, the original encoded message is returned with a warning.
 * @param encodedMsg
 * @param variables
 * @param i18nConfig - The config whose locale aliases to use; defaults to the active one.
 * @returns
 */
export function formatMessage(
  encodedMsg: string,
  variables: Record<string, string>,
  locales?: string | string[],
  dataFormat?: StringFormat,
  i18nConfig?: I18nConfig
): string {
  try {
    // Fallback helpers also work before initializeGT(). Once configured, use
    // its custom mapping so app aliases never reach Intl as language codes.
    if (!i18nConfig && !isI18nConfigInitialized()) {
      return formatUnconfiguredMessage(encodedMsg, {
        variables,
        locales,
        dataFormat,
      });
    }
    return (i18nConfig ?? getActiveI18nConfig()).formatMessage(
      encodedMsg,
      undefined,
      {
        variables,
        locales,
        dataFormat,
      }
    );
  } catch {
    logger.warn(createInterpolationFailureMessage(encodedMsg));
    return encodedMsg;
  }
}
