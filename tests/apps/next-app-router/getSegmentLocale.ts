import { headers } from 'next/headers';

export default async function getLocale() {
  return (await headers()).get('accept-language') === 'fr' ? 'fr' : 'en';
}
