import { T, Derive, derive, useGT } from 'gt-next';
import { getSubject, getPlace } from './helpers.js';
import { makeLabels } from './labels.js';

export default function Page({ kind }: { kind: string }) {
  const t = useGT();
  const labels = makeLabels(t);
  const s = t`We went to ${derive(getPlace(kind))} today`;
  return (
    <div title={s} aria-label={labels[0]}>
      <T>
        Hello <Derive>{getSubject(kind)}</Derive>, welcome.
      </T>
    </div>
  );
}
