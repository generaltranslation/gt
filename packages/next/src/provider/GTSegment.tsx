import { encodeTranslations } from './encodeTranslations';
import { getLocale } from '../request/getLocale';
import type { GTSegmentProps } from '../utils/types';
import { Client_GTSegment } from '../utils/client-boundary';

export async function GTSegment({ translations, children }: GTSegmentProps) {
  const compact =
    process.env._GENERALTRANSLATION_COMPACT_INLINE === 'true'
      ? encodeTranslations(translations)
      : undefined;
  return (
    <Client_GTSegment
      locale={await getLocale()}
      translations={compact ?? translations}
    >
      {children}
    </Client_GTSegment>
  );
}
