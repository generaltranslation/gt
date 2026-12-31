import { getLocale } from '../request/getLocale';
import type { GTSegmentProps } from '../utils/types';
import { Client_GTSegment } from '../utils/client-boundary';

export async function GTSegment({ translations, children }: GTSegmentProps) {
  return (
    <Client_GTSegment locale={await getLocale()} translations={translations}>
      {children}
    </Client_GTSegment>
  );
}
