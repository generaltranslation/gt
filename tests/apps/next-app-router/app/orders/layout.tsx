import type { ReactNode } from 'react';
import { OrdersNav } from './orders-nav';

export default function OrdersLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <>
      <OrdersNav />
      {children}
    </>
  );
}
