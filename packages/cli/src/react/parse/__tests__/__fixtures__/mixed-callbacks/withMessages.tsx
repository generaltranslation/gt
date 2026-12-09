import { useMessages } from 'gt-next';
import { labels } from './labels';
export function B() {
  const m = useMessages();
  return labels(m);
}
