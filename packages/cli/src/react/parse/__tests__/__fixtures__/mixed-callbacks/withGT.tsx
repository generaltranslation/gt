import { useGT } from 'gt-next';
import { labels } from './labels';
export function A() {
  const t = useGT();
  return labels(t);
}
