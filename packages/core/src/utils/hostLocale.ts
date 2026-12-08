let locale: string | undefined;

/** The host's locale, read once, for formatting whose caller names none. */
export function hostLocale(): string {
  return (locale ??= new Intl.DateTimeFormat().resolvedOptions().locale);
}
