import type { ReactNode } from 'react';

// A route imported by a Client Component also compiles into the client SSR graph.
export function renderSegment(_id: string, children: ReactNode) {
  return children;
}
