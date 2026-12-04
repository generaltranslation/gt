import type {
  EncodedTranslationOptions,
  GTTranslationOptions,
  RegisterableMessages,
} from './types';
import { formatIcu } from 'generaltranslation/internal';
import {
  getI18nConfig,
  isI18nConfigInitialized,
} from '../i18n-config/singleton-operations';
import { RESERVED_NAME_PREFIX } from '@generaltranslation/icu/internal';
import { createInterpolationFailureMessage } from './messages';
import logger from '../logs/logger';
import { extractVariables } from './extractVariables';
import { hashContent } from '../utils/hashContent';
import { encodeMsg } from './encodeMsg';
import { msgString } from './msgString';

/**
 * Registers a message to be translated. Returns the message unchanged if no options are provided.
 * @param {string | string[]} message The message to encode.
 * @param {GTTranslationOptions} [options] The options to encode.
 * @returns The message or array of messages.
 *
 * @note - This function registers the message before the build process. The actual translation does not
 * occur until the m() function is invoked.
 *
 * @note - Message format
 * A message is broken into two parts separated by colons:
 * - interpolated content - the content with interpolated variables
 * - hash + options - a unique identifier for the source content and options for the translation
 *
 * @example - Basic usage
 *
 * const message1 = msg('Hello, World!');
 * console.log(message1); // "Hello, World!"
 *
 * const message2 = msg('Hello, {name}!', { name: 'Brian' });
 * console.log(message2); // "Hello, Brian:eyIkX2hhc2giOiAiMHgxMjMiLCAiJF9zb3VyY2UiOiAiSGVsbG8sIHtuYW1lfSEiLCAibmFtZSI6ICJCcmlhbiJ9"
 *
 * @example - Array usage
 *
 * const messages = msg(['Hello, Alice!', 'Hello, Bob!']);
 * console.log(messages); // ["Hello, Alice!", "Hello, Bob!"]
 *
 * @example - When specifying an id for an array, each message will have a unique id of `${id}.${index}`
 * const messages = msg(['Hello, Alice!', 'Hello, Bob!'], { $id: 'greetings' });
 * // "Hello, Alice!" id: "greetings.0"
 * // "Hello, Bob!" id: "greetings.1"
 *
 * @important Internal note: until other packages are updated to use i18n-context practices, msg cannot use any functions that use i18nCache at all!
 */
export function msg<T extends RegisterableMessages = string>(message: T): T;
export function msg<T extends RegisterableMessages = string>(
  message: T,
  options?: GTTranslationOptions
): T extends string ? string : string[];
export function msg(
  message: RegisterableMessages,
  options?: GTTranslationOptions
): RegisterableMessages {
  if (options?.$format === 'STRING') return msgString(message, options);

  // Handle array
  if (typeof message !== 'string') {
    if (!options) return message;
    return message.map((m, i) =>
      msg(m, {
        ...options,
        // ignore if $id is an empty string or not defined
        ...(options.$id && { $id: `${options.$id}.${i}` }),
      })
    );
  }

  if (!options) {
    return message;
  }

  const variables = extractVariables(options);
  let interpolatedString: string;
  try {
    interpolatedString = formatIcu(message, {
      // A message can be written before GT is set up, when there is no default locale to read yet: formatIcu() then formats in the host's.
      // The default locale can be an alias of the custom mapping, which the formatter does not know.
      locales: isI18nConfigInitialized()
        ? getI18nConfig().resolveCanonicalLocale(
            getI18nConfig().getDefaultLocale()
          )
        : undefined,
      values: {
        ...variables,
        [RESERVED_NAME_PREFIX]: 'other',
      },
    });
  } catch {
    logger.warn(createInterpolationFailureMessage(message));
    return message;
  }

  // Encode options
  const $_source = message;
  const $_hash =
    options.$_hash ||
    hashContent(message, {
      $format: 'ICU',
      ...options,
    });

  const encodedOptions: EncodedTranslationOptions = {
    ...options,
    $_source,
    $_hash,
  };
  return encodeMsg(interpolatedString, encodedOptions);
}
