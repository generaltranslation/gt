import Link from 'next/link';
import { T, useGT } from 'gt-next';
import { SharedClient } from '../shared-client';
import { OrdersClient } from './orders-client';

export default function Orders() {
  const t = useGT();

  return (
    <main className='page'>
      <section className='panel'>
        <p className='label'>Server component of the orders page</p>
        <T>
          <p>This paragraph is translated in the orders page on the server.</p>
        </T>
        <p>{t`A string from useGT in the orders page on the server.`}</p>
        <p>{t`Shipped orders`}</p>
        <p>{t`Orders delivered`}</p>
        <p>{t`Orders returned`}</p>
        <Link href='/'>Home</Link>
      </section>
      <OrdersClient />
      <SharedClient />
    </main>
  );
}
