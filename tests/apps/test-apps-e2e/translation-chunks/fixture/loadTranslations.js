import { catalogs } from './inventory.json';
export async function loadTranslations(locale) {
  return catalogs[locale];
}
