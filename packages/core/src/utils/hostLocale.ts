let locale: string | undefined;

/**
 * The host's locale, for formatting whose caller names none, as the `Intl`
 * formatters use it. Only this package reads it, like the host's time zone:
 * `@generaltranslation/format` takes its locales as arguments. It is read
 * once; pass `locales` to choose.
 */
export function hostLocale(): string {
  return (locale ??= new Intl.DateTimeFormat().resolvedOptions().locale);
}
