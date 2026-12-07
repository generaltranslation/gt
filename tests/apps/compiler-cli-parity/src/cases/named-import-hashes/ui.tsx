import type { ReactNode } from 'react';

export function Var({ children }: { children: ReactNode }) {
  return <em>{children}</em>;
}
