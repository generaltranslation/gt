import { getGT, getLocale } from 'gt-next/server';
import { NavLinks } from '../nav-links';

export default async function ServerOnlyPage() {
  const t = await getGT();
  const locale = await getLocale();
  return (
    <main className='page'>
      <section className='panel'>
        <span>Server locale: {locale}</span>
        <p>{t`A server-translated string from getGT.`}</p>
      </section>
      <NavLinks locale={locale} />
    </main>
  );
}
