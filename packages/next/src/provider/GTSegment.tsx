import { getLocale } from '../request/getLocale';
import type { GTSegmentProps } from '../utils/types';
import { Client_GTSegment } from '../utils/client-boundary';
import {
  invalidSegmentPropsError,
  segmentConfigError,
} from '../errors/createErrors';
import { PlacedTranslations } from './PlacedTranslations';
import { loadRootTranslations } from './splitTranslations';

export async function GTSegment(props: GTSegmentProps) {
  const { children, translations } = props;
  if ('experimentalScope' in props) {
    const { experimentalScope } = props;
    if (
      'translations' in props ||
      (experimentalScope !== 'route' && experimentalScope !== 'root')
    ) {
      throw new Error(invalidSegmentPropsError);
    }
    if (process.env._GENERALTRANSLATION_EXPLICIT_SEGMENTS !== 'true') {
      throw new Error(segmentConfigError);
    }
    if (experimentalScope === 'route') {
      // When the compiler cannot mark a route, its layout or the root supplies the translations.
      return 'id' in props &&
        typeof props.id === 'string' &&
        'file' in props &&
        typeof props.file === 'string'
        ? PlacedTranslations({ id: props.id, file: props.file, children })
        : children;
    }
  } else if (translations === undefined) {
    throw new Error(invalidSegmentPropsError);
  }
  const locale = await getLocale();
  return (
    <Client_GTSegment
      locale={locale}
      translations={translations ?? (await loadRootTranslations(locale))}
    >
      {children}
    </Client_GTSegment>
  );
}
