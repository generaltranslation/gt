import type { Content } from '@generaltranslation/format';
import type { I18nConfig } from '../../i18n-config/I18nConfig';
import { getI18nConfig } from '../../i18n-config/singleton-operations';
import type { InlineTranslations } from '../../types-dir/inline';

// Matching a locale to a configured one costs more than rendering a message,
// and a render asks for the same locale at every call site.
let resolved:
  | { config: I18nConfig; locale: string; translationLocale?: string }
  | undefined;

/**
 * The translation embedded at the call site for `locale`, or undefined when
 * `locale` needs no translation or was not embedded. The callback receives the
 * configured spelling of the locale, which is what the compiler embeds under.
 */
export function lookupInlineTranslation<T extends Content>(
  inline: InlineTranslations<T>,
  locale: string
): T | undefined {
  const config = getI18nConfig();
  if (resolved?.config !== config || resolved.locale !== locale) {
    // Invalid or unconfigured locales fall through to the cache lookup
    const translationLocale = config.determineLocale(locale);
    resolved = {
      config,
      locale,
      translationLocale:
        translationLocale &&
        config.requiresTranslation({ locale: translationLocale })
          ? translationLocale
          : undefined,
    };
  }
  return resolved.translationLocale === undefined
    ? undefined
    : inline(resolved.translationLocale);
}
