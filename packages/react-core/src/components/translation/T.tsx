import { useTranslate } from '../../hooks/external-store';
import { useEnableI18n, useLocale } from '../../hooks/condition-store';
import { useDefaultLocale } from '../../hooks/i18n-config';
import { getI18nConfig } from 'gt-i18n/internal';
import { useMemo, useRef, type ReactNode } from 'react';
import { renderPreparedT } from '../../utils/rendering/renderPipeline.rsc';
import {
  prepareTaggedSourceChildren,
  type TProps,
} from '../../utils/translation/prepareT.shared';
import { usePrepareT } from '../../utils/translation/usePrepareT';
import type { GTMarker } from '../../utils/marker';

// ===== Component ===== //

/**
 * External-store version of the `<T>` component.
 */
function T(props: TProps): ReactNode {
  return props._spliced !== undefined
    ? useComputeSplicedT(props)
    : useComputeT(props);
}

function GtInternalTranslateJsx(props: TProps): ReactNode {
  return props._spliced !== undefined
    ? useComputeSplicedT(props)
    : useComputeT(props);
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
 * Renders the translation the compiler spliced into the chunk, with no
 * catalog lookup.
 */
function useComputeSplicedT({
  children: sourceChildren,
  _spliced,
}: TProps): ReactNode {
  const locale = useLocale();
  const defaultLocale = useDefaultLocale();
  const enableI18n = useEnableI18n();
  const taggedSourceChildren = useMemo(
    () => prepareTaggedSourceChildren(sourceChildren),
    [sourceChildren]
  );
  return renderPreparedT({
    taggedSourceChildren,
    targetJsxChildren: _spliced,
    locale,
    defaultLocale,
    enableI18n,
    shouldTranslate: enableI18n && _spliced != null,
  });
}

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
