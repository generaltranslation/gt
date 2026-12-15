import { GTSegment } from 'gt-next';
import { ClientDemo } from '../client-demo';
import { OrderStatus } from './order-status';

export default function History() {
  return (
    <GTSegment experimentalScope='route'>
      <ClientDemo />
      <OrderStatus />
    </GTSegment>
  );
}
