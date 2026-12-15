import { GTSegment } from 'gt-next';
import { OrdersNav } from './orders-nav';

export default function OrdersLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <GTSegment experimentalScope='route'>
      <OrdersNav />
      {children}
    </GTSegment>
  );
}
