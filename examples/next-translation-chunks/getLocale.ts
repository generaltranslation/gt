import { cookies } from 'next/headers';

export async function getLocale() {
  const locale = (await cookies()).get('generaltranslation.locale')?.value;
  return locale === 'fr' ? 'fr' : 'en';
}
