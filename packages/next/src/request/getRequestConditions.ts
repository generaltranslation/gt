import { getLocale } from './getLocale';

export async function getRequestConditions() {
  return { _locale: await getLocale() };
}
