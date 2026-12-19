import { msg } from 'gt-next';
import { View } from './View';
export default function Page() {
  return <View note={msg`Rosemary`} />;
}
