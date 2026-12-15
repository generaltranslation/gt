import { GTSegment } from 'gt-next';
import { getLocale } from 'gt-next/server';
import { ClientDemo } from './client-demo';

export default async function Home() {
  const manual = { dcec2ca4a53c4f6c: 'Traduction manuelle' };
  return (
    <GTSegment translations={(await getLocale()) === 'fr' ? manual : {}}>
      <ClientDemo />
    </GTSegment>
  );
}
