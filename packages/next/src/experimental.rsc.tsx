import { GTSegment as ClientGTSegment } from 'gt-react/experimental';
import type { GTSegmentProps } from './experimental';
import { getLocale } from './request/getLocale';
import { initializeGTServer } from './setup/initGT.server';

initializeGTServer();

export type { GTSegmentProps };

/** Passes this route's translations to client components for the request locale. */
export async function GTSegment(props: GTSegmentProps) {
  return <ClientGTSegment {...props} locale={await getLocale()} />;
}
