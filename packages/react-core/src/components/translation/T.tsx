import { useTranslate } from '../../hooks/external-store';
import {
  getLiveSwitch,
  useEnableI18n,
  useLocale,
} from '../../hooks/condition-store';
import { useDefaultLocale } from '../../hooks/i18n-config';
import {
  useI18nStore,
  useTranslationsSnapshot,
} from '../../i18n-store/useI18nStore';
import { getI18nConfig, resolveDerivableText } from 'gt-i18n/internal';
import { useMemo, useRef, type ReactNode } from 'react';
import { renderPreparedT } from '../../utils/rendering/renderPipeline.rsc';
import {
  prepareSourceJsxChildren,
  prepareT,
  prepareTaggedSourceChildren,
  type TProps,
} from '../../utils/translation/prepareT.shared';
import {
  idTaggingEnabled,
  resolveTagHash,
} from '../../utils/translation/resolveTagHash';
import { usePrepareT } from '../../utils/translation/usePrepareT';
import type { GTMarker } from '../../utils/marker';

// ===== Component ===== //

function SplicedT(props: TProps): ReactNode {
  return useComputeSplicedT(props);
}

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
 * Renders the translation the compiler spliced into the chunk, with no
 * catalog lookup.
 */
function useComputeSplicedT({
  children: sourceChildren,
  _spliced,
  ...params
}: TProps): ReactNode {
  const locale = useLocale();
  const defaultLocale = useDefaultLocale();
  const enableI18n = useEnableI18n();
  const i18nStore = useI18nStore();
  const translationsSnapshot = useTranslationsSnapshot();
  const shouldTranslate =
    enableI18n && getI18nConfig().requiresTranslation({ locale });
  const live = getLiveSwitch();
  const slotLocale = live?.c?.() ?? live?.l?.();
  const useCatalog =
    shouldTranslate && slotLocale !== undefined && slotLocale !== locale;
  const taggedSourceChildren = useMemo(
    () => prepareTaggedSourceChildren(sourceChildren),
    [sourceChildren]
  );
  if (useCatalog) {
    const prepared = prepareT({
      sourceChildren,
      params: {
        context: resolveDerivableText(params.context),
        id: params.id,
        _hash: params._hash,
        format: params.format,
        maxChars: params.maxChars,
        requiresReview: params.requiresReview,
      },
      locale,
    });
    const catalogTranslation = i18nStore.getTranslateSnapshot(
      {
        locale,
        content: prepared.sourceJsxChildren,
        options: prepared.targetOptions,
      },
      translationsSnapshot
    );
    const hasCatalogHit = catalogTranslation != null;
    return renderPreparedT({
      taggedSourceChildren: prepared.taggedSourceChildren,
      targetJsxChildren: hasCatalogHit
        ? catalogTranslation
        : prepared.sourceJsxChildren,
      locale: hasCatalogHit ? locale : defaultLocale,
      defaultLocale,
      enableI18n,
      shouldTranslate,
      hash: prepared.targetOptions.$_hash,
    });
  }
  const targetJsxChildren =
    typeof _spliced === 'function' ? _spliced() : _spliced;
  const hash = idTaggingEnabled()
    ? resolveTagHash(prepareSourceJsxChildren(taggedSourceChildren), {
        $format: 'JSX',
        $id: params.id,
        $context: resolveDerivableText(params.context),
        $maxChars: params.maxChars,
        $requiresReview: params.requiresReview,
        $_hash: params._hash,
      })
    : undefined;
  return renderPreparedT({
    taggedSourceChildren,
    targetJsxChildren,
    locale,
    defaultLocale,
    enableI18n,
    shouldTranslate: shouldTranslate && targetJsxChildren != null,
    hash,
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
