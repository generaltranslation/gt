import { GTSegment as ReactGTSegment, useLocale } from 'gt-react';
import { createGtNextDiagnostic } from '../errors/diagnostics';
import type { GTSegmentProps, ManualGTSegmentProps } from '../utils/types';

function validateClientSegment(props: GTSegmentProps) {
  if (props.translations === undefined) {
    throw new Error(
      createGtNextDiagnostic({
        severity: 'Error',
        whatHappened:
          'GTSegment cannot select translations by ID in a Client Component',
        fix: 'Render GTSegment in a Server Component or pass translations explicitly',
      })
    );
  }
}

export function ClientGTSegment(props: ManualGTSegmentProps) {
  if (process.env.NODE_ENV !== 'production') validateClientSegment(props);
  return <ReactGTSegment {...props} locale={useLocale()} />;
}
