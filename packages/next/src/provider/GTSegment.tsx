import { getLocale } from '../request/getLocale';
import type { GTSegmentProps } from '../utils/types';
import { Client_GTSegment } from '../utils/client-boundary';
import {
  invalidSegmentPropsError,
  rootSegmentError,
  segmentConfigError,
  unmarkedRouteSegmentWarning,
} from '../errors/createErrors';
import { PlacedTranslations } from './PlacedTranslations';

let warnedUnmarkedRoute = false;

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
    // The provider consumes its direct root child before React renders it.
    if (experimentalScope === 'root') throw new Error(rootSegmentError);
    if (
      !('id' in props && typeof props.id === 'string') ||
      !('file' in props && typeof props.file === 'string')
    ) {
      if (
        process.env.NODE_ENV === 'production' &&
        process.env._GENERALTRANSLATION_SPLIT_TRANSLATIONS === 'true' &&
        !warnedUnmarkedRoute
      ) {
        warnedUnmarkedRoute = true;
        console.warn(unmarkedRouteSegmentWarning);
      }
      return children;
    }
    return PlacedTranslations({ id: props.id, file: props.file, children });
  }
  if (translations === undefined) throw new Error(invalidSegmentPropsError);
  return (
    <Client_GTSegment locale={await getLocale()} translations={translations}>
      {children}
    </Client_GTSegment>
  );
}
