import { useGT } from 'gt-next';
export function Startup() {
  const t = useGT();
  return <output>{t`Daffodil`}</output>;
}
