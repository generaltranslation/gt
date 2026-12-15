import { T, Var } from 'gt-next';
import { getGT, getLocale } from 'gt-next/server';
import { connection } from 'next/server';
import { ClientDemo } from './client-demo';

export default async function Home() {
  const t = await getGT();
  const locale = await getLocale();
  if (process.env.CHECK_SEGMENTS === '1') await connection();
  const renderedAt = new Date().toISOString();

  return (
    <main className='page'>
      <section className='panel'>
        <p className='label'>Next.js App Router</p>
        <h1>gt-next RSC + SSR test</h1>
        <div className='meta'>
          <span>Server locale: {locale}</span>
          <span>Rendered: {renderedAt}</span>
        </div>
      </section>

      <section className='panel'>
        <p className='label'>Server component</p>
        <T>
          <p>
            This paragraph is translated in a React Server Component, with a
            runtime value: <Var>{renderedAt}</Var>
          </p>
        </T>
        <p>{t`A server-translated string from getGT.`}</p>
      </section>

      <ClientDemo />
    </main>
  );
}
