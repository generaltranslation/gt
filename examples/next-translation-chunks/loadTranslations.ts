export async function loadTranslations(locale: string) {
  return (await import(`./translations/${locale}.json`)).default;
}
