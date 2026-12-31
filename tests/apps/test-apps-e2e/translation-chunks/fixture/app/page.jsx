import { GTSegment } from 'gt-next/experimental/chunks';
import { msg } from 'gt-next';
import { View } from './View';
export default function Page() {
  return (
    <GTSegment id='app/page'>
      <View note={msg`Rosemary`} />
    </GTSegment>
  );
}
