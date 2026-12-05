'use client';

import {
  LocaleSelector,
  T,
  derive,
  msg,
  useGT,
  useLocale,
  useMessages,
} from 'gt-next';
import { Shipped } from './shipped';

export function ClientDemo() {
  const t = useGT();
  const m = useMessages();
  const locale = useLocale();
  const status = 'delivered';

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
      <p id='delivered'>{t`Orders ${derive(status)}`}</p>
      <p id='returned'>{m(msg('Orders returned'))}</p>
    </section>
  );
}
