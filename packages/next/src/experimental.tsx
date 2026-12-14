'use client';

import { useLocale } from 'gt-react';
import {
  GTSegment as ReactGTSegment,
  type GTSegmentProps as ReactGTSegmentProps,
} from 'gt-react/experimental';

export type GTSegmentProps = Omit<ReactGTSegmentProps, 'locale'>;

export function GTSegment(props: GTSegmentProps) {
  return <ReactGTSegment {...props} locale={useLocale()} />;
}
