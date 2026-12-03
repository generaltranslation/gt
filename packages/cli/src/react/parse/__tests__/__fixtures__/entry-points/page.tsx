import { T, Derive, derive, useGT } from 'gt-next';
import { getSubject, getPlace } from './helpers';
import { makeLabels } from './labels';

export default function Page({ kind }: { kind: string }) {
  const gt = useGT();
  const labels = makeLabels(gt);
  const s = gt(`We went to ${derive(getPlace(kind))} today`);
  return (
    <div title={s} aria-label={labels[0]}>
      <T>
        Hello <Derive>{getSubject(kind)}</Derive>, welcome.
      </T>
    </div>
  );
}
