import { GTSegment } from 'gt-next';
import Orders from './page';

export default function OrdersPage() {
  return (
    <GTSegment key='orders' experimentalScope='route'>
      <Orders />
    </GTSegment>
  );
}
