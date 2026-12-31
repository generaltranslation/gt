import { useGT } from 'gt-next';
export function common(t) {
  return t`Jasmine`;
}

export function useUnused() {
  const t = useGT();
  return t`Lotus`;
}
