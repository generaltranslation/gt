import { getLocale } from '../request/getLocale';
import { getServerI18nCache } from '../setup/ServerI18nCache';
import type { GTSegmentProps } from '../utils/types';
import { Client_GTSegment } from '../utils/client-boundary';

export async function GTSegment({
  translations,
  _experimentalSegmentId,
  children,
}: GTSegmentProps) {
  const locale = await getLocale();
  const selected =
    translations ??
    (_experimentalSegmentId === undefined
      ? {}
      : await getServerI18nCache().getSegmentTranslations(
          locale,
          _experimentalSegmentId
        ));
  return (
    <Client_GTSegment locale={locale} translations={selected}>
      {children}
    </Client_GTSegment>
  );
}
