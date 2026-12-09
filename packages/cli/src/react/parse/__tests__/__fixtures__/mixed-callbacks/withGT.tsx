import { useGT } from 'gt-next';
import { labels } from './labels';
export function A() {
  const gt = useGT();
  return labels(gt);
}
