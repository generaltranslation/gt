import { GTSegment as ReactGTSegment, useLocale } from 'gt-react';
import type { GTSegmentProps } from '../utils/types';

export function ClientGTSegment(props: GTSegmentProps) {
  return <ReactGTSegment {...props} locale={useLocale()} />;
}
