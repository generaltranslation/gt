import { cookies } from 'next/headers';

export async function getLocale() {
  return (await cookies()).get('generaltranslation.locale')?.value ?? 'en';
}
