import { cookies } from 'next/headers';
import config from './gt.config.json';
export default async function getLocale() {
  const lang = (await cookies()).get('generaltranslation.locale')?.value;
  return config.locales.includes(lang) ? lang : 'en';
}
