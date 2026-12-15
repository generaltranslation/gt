import { GTSegment as ReactGTSegment, useLocale } from 'gt-react';
import type { GTSegmentProps } from '../utils/types';

export function ClientGTSegment({
  translations = {},
  children,
}: GTSegmentProps) {
  return (
    <ReactGTSegment locale={useLocale()} translations={translations}>
      {children}
    </ReactGTSegment>
  );
}
