import { useGT } from 'gt-next';

export function label(t) {
  return t`Shared label`;
}
export function useUnusedLabel() {
  const t = useGT();
  return t`Unused label`;
}
