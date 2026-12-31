import { getGT } from 'gt-next/server';
import { label } from '../../shared/labels';
import { Card } from './Card';
export default async function Page() {
  const t = await getGT();
  return (
    <main>
      {t`Server title`}
      {label(t)}
      <Card />
    </main>
  );
}
