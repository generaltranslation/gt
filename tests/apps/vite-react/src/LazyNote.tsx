import { T, n, part, plural, t } from 'gt-react';

export function LazyNote() {
  return (
    <section className='panel'>
      <p className='label'>Lazy chunk</p>
      <T>
        <p>This note loads in its own chunk.</p>
      </T>
      <p>
        {t`${plural({ count: 1 }, { one: '1 item', other: part`${n} items` })}`}
      </p>
    </section>
  );
}
