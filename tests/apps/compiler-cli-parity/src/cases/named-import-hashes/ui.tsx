import type { ReactNode } from 'react';

export function Var({ children }: { children: ReactNode }) {
  return <em>{children}</em>;
}

export function Card({
  header,
  children,
}: {
  header: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      {header}
      {children}
    </section>
  );
}
