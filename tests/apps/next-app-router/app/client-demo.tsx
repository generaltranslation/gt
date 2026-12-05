'use client';

import { LocaleSelector, T, useGT, useLocale } from 'gt-next';
import { Shipped } from './shipped';

export function ClientDemo() {
  const t = useGT();
  const locale = useLocale();

  return (
    <section className='panel'>
      <p className='label'>Client component</p>
      <div className='meta'>
        <span>Client locale: {locale}</span>
      </div>
      <LocaleSelector />
      <T>
        <p>This paragraph is translated in a client component.</p>
      </T>
      <p>{t`A client-translated string from useGT.`}</p>
      <Shipped t={t} />
    </section>
  );
}
