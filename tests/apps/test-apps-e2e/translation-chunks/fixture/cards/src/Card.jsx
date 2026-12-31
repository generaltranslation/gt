import { T, useGT, msg, useMessages, derive } from 'gt-next';
import { useState } from 'react';
import { extra } from '../../app/extra';
import { leaf } from '../../app/leaf';
const deferred = msg`Bergamot`;
export function Card({ id }) {
  const t = useGT(),
    m = useMessages(),
    [detail, set] = useState('');
  return (
    <section
      id={id}
      ref={(node) => {
        if (node) node.dataset.hydrated = 'yes';
      }}
    >
      <input />
      <strong>{t`Magnolia`}</strong>
      <mark>
        <T>Orchid</T>
      </mark>
      <s>{extra(t)}</s>
      <i>{m(deferred)}</i>
      <em>{t`Violet ${derive(id === 'one' ? 'red' : 'blue')}`}</em>
      <u>{leaf(t)}</u>
      <button
        onClick={async () =>
          set((await import('../../app/Nested').then(({ label }) => label))(t))
        }
      >
        more
      </button>
      <output>{detail}</output>
    </section>
  );
}
