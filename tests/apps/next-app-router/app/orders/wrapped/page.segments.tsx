import { GTSegment } from 'gt-next';
import { SharedClient } from '../../shared-client';

export default function Wrapped() {
  return (
    <div>
      <GTSegment experimentalScope='route'>
        <SharedClient />
      </GTSegment>
    </div>
  );
}
