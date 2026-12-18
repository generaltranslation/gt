import { useGT } from 'gt-next';
import { labels } from './labels';
export function B() {
  const t = useGT();
  return labels(t({ context: 'noun' }));
}
