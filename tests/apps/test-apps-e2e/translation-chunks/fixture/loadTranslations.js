export async function loadTranslations(locale) {
  return (await import(`./translations/${locale}.json`)).default;
}
