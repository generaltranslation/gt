'use client';
import { useGT } from 'gt-next';
import { useState } from 'react';

const startup = import('./Startup');
export function Shell({ children }) {
  return children;
}

export function Header() {
  const t = useGT();
  const [Startup, set] = useState(null);
  return (
    <header>
      {t`Sunflower`}
      <button
        id='startup'
        onClick={async () => {
          const { Startup: StartupComponent } = await startup;
          set(() => StartupComponent);
        }}
      >
        reveal
      </button>
      {Startup && <Startup />}
    </header>
  );
}
