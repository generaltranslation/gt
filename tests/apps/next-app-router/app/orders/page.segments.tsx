import { GTSegment } from 'gt-next';
import Orders from './page';

export default function OrdersPage() {
  return (
    <GTSegment experimentalScope='route'>
      <Orders />
    </GTSegment>
  );
}
