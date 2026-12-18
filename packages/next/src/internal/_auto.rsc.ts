import { createElement, type ReactNode } from 'react';
import { GTSegment } from '../experimental/chunks';

export function renderSegment(id: string, children: ReactNode) {
  if (children == null) return children;
  return createElement(GTSegment, { id }, children);
}
