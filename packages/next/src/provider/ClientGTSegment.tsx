import { GTSegment as ReactGTSegment, useLocale } from 'gt-react';
import { createGtNextDiagnostic } from '../errors/diagnostics';
import type { ManualGTSegmentProps } from '../utils/types';

export function ClientGTSegment(props: ManualGTSegmentProps) {
  if ('experimentalScope' in props || !('translations' in props)) {
    throw new Error(
      createGtNextDiagnostic({
        severity: 'Error',
        whatHappened: 'A client GTSegment requires a translations prop',
        fix: 'Pass translations={catalog} or render GTSegment with experimentalScope from a server component',
      })
    );
  }
  return <ReactGTSegment {...props} locale={useLocale()} />;
}
