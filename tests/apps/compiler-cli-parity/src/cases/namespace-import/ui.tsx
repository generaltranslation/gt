import type { ReactNode } from 'react';

export function Var({ children }: { children: ReactNode }) {
  return <code>{children}</code>;
}
