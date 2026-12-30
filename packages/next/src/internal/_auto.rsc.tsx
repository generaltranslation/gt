import type { ReactNode } from 'react';
import { GTSegment } from '../experimental/chunks';

export function renderSegment(id: string, children: ReactNode) {
  if (children == null) return children;
  return <GTSegment id={id}>{children}</GTSegment>;
}
