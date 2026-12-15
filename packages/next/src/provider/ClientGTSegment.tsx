import { GTSegment as ReactGTSegment, useLocale } from 'gt-react';
import type { ManualGTSegmentProps } from '../utils/types';

export function ClientGTSegment(props: ManualGTSegmentProps) {
  return <ReactGTSegment {...props} locale={useLocale()} />;
}
