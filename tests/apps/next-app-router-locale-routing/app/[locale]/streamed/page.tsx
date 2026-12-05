import { getGT, getLocale } from 'gt-next/server';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { ClientDemo } from '../client-demo';
import { NavLinks } from '../nav-links';

async function Delayed() {
  await new Promise((resolve) => setTimeout(resolve, 300));
  return <ClientDemo />;
}

export default async function StreamedPage() {
  await connection();
  const t = await getGT();
  const locale = await getLocale();
  return (
    <main className='page'>
      <section className='panel'>
        <span>Server locale: {locale}</span>
        <p>{t`A server-translated string from getGT.`}</p>
      </section>
      <NavLinks locale={locale} />
      <Suspense fallback={<p>Loading streamed client component</p>}>
        <Delayed />
      </Suspense>
    </main>
  );
}
