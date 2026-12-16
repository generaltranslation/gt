import catalogs from './catalogs.json';
export async function loadTranslations(locale) {
  return catalogs[locale];
}
