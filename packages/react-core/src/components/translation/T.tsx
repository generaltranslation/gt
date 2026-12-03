import { useTranslate } from '../../hooks/external-store';
import { getI18nConfig } from 'gt-i18n/internal';
import { useRef, type ReactNode } from 'react';
import { renderPreparedT } from '../../utils/rendering/renderPipeline.rsc';
import type { TProps } from '../../utils/translation/prepareT.shared';
import { usePrepareT } from '../../utils/translation/usePrepareT';
import type { GTMarker } from '../../utils/marker';
import { SplicedT } from './SplicedT';

// ===== Component ===== //

function LookupT(props: TProps): ReactNode {
  return useComputeT(props);
}

/**
 * External-store version of the `<T>` component.
 */
function T(props: TProps): ReactNode {
  return props._spliced !== undefined ? (
    <SplicedT {...props} />
  ) : (
    <LookupT {...props} />
  );
}

function GtInternalTranslateJsx(props: TProps): ReactNode {
  return props._spliced !== undefined ? (
    <SplicedT {...props} />
  ) : (
    <LookupT {...props} />
  );
}

/** @internal _gtt - The GT transformation for the component. */
T._gtt = { kind: 'translate' } satisfies GTMarker;
GtInternalTranslateJsx._gtt = {
  kind: 'translate',
  automatic: true,
} satisfies GTMarker;

export { GtInternalTranslateJsx, T };

const usePrevTranslationRef: () => { current: ReactNode | null } | null =
  process.env.NODE_ENV === 'production'
    ? () => null
    : function usePrevTranslationRefDev() {
        return useRef<ReactNode | null>(null);
      };

/**
 * Render logic
 */
function useComputeT({
  children: sourceChildren,
  ...params
}: TProps): ReactNode {
  // Prepare our source children for rendering
  const {
    defaultLocale,
    locale,
    enableI18n,
    taggedSourceChildren,
    lookup,
    hash,
    shouldTranslate,
  } = usePrepareT({
    sourceChildren,
    params,
  });

  // Lookup translation in cache
  const targetJsxChildren = useTranslate(lookup);

  // Tx hot reload: render previous translation while loading new one
  // TODO: account for success vs loading vs failed request states
  const prev = usePrevTranslationRef();
  if (
    process.env.NODE_ENV !== 'production' &&
    prev != null &&
    getI18nConfig().isDevHotReloadEnabled() &&
    targetJsxChildren == null &&
    prev.current != null &&
    shouldTranslate
  ) {
    return prev.current;
  }

  const result = renderPreparedT({
    taggedSourceChildren,
    targetJsxChildren,
    locale,
    defaultLocale,
    enableI18n,
    shouldTranslate,
    hash,
  });

  if (prev != null) {
    prev.current = result;
  }

  return result;
}
