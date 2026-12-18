import { GTSegment } from 'gt-next/experimental/chunks';
import { Welcome } from './Welcome';

export default function HomePage() {
  return (
    <GTSegment id='app/page'>
      <Welcome />
    </GTSegment>
  );
}
