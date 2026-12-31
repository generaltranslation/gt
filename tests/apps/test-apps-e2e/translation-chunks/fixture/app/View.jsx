'use client';
import { lazy, Suspense, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useGT, useMessages } from 'gt-next';
import { common } from './common';
const L = lazy(() =>
  import('../cards/src/Card').then(({ Card }) => ({ default: Card }))
);
const D = dynamic(() => import('../cards/src/Card').then((mod) => mod.Card));
export function View({ note }) {
  const t = useGT(),
    m = useMessages(),
    [text, set] = useState(''),
    [open, show] = useState(true);
  return (
    <main
      ref={(node) => {
        if (node) node.dataset.ready = 'yes';
      }}
    >
      <h1>{t`Lavender`}</h1>
      <b>{common(t)}</b>
      <Link href='/other' prefetch={false}>
        other
      </Link>
      <small>{m(note)}</small>
      <button id='open' onClick={() => show(true)}>
        open
      </button>
      <button
        id='run'
        onClick={async () => {
          try {
            const result = await import('./Helper').then(
              ({ label, localized = label(t) }) => localized
            );
            set(result);
          } catch {
            set('retry');
          }
        }}
      >
        run
      </button>
      <span>{text}</span>
      <button
        id='computed'
        data-label='sun'
        onClick={async (e) => {
          const name = e.currentTarget.dataset.label;
          set((await import(`./computed/${name}.js`)).describe(t));
        }}
      >
        computed
      </button>
      <button
        id='literal'
        onClick={async () => {
          set((await import('./computed/sun.js')).describe(t));
        }}
      >
        literal
      </button>
      {open && (
        <>
          <Suspense fallback='wait'>
            <L id='one' />
          </Suspense>
          <Suspense fallback='wait'>
            <D id='two' />
          </Suspense>
        </>
      )}
    </main>
  );
}
