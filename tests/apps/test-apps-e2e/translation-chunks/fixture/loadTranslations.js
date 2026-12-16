import { catalogs } from './inventory.json';
export default async function loadTranslations(locale) {
  return catalogs[locale];
}
