import { T, Derive, derive, useGT } from 'gt-next';
import { getSubject, getPlace, getTone, TONES } from './helpers.js';
import { makeLabels } from './labels.js';

function mark(..._args: unknown[]): void {}

@mark
export class PageModel {}

function getLocalTone(kind: string) {
  return getTone(kind);
}

export default function Page({ kind }: { kind: 'a' | 'b' }) {
  const t = useGT();
  const labels = makeLabels(t);
  const s = t`We went to ${derive(getPlace(kind))} today`;
  return (
    <div title={s} aria-label={labels[0]}>
      <T>
        Hello <Derive>{getSubject(kind)}</Derive>, welcome.
      </T>
      <T context={derive(getTone(kind))}>Imported</T>
      <T context={derive(getLocalTone(kind))}>Local</T>
      <T context={derive(TONES[kind])}>Object</T>
    </div>
  );
}
