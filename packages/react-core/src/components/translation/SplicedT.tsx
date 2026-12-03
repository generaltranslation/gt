import { useMemo, type ReactNode } from 'react';
import { getI18nConfig, resolveDerivableText } from 'gt-i18n/internal';
import { useEnableI18n, useLocale } from '../../hooks/condition-store';
import { useDefaultLocale } from '../../hooks/i18n-config';
import { useLiveSwitchVersion } from '../../hooks/liveSwitch';
import {
  useI18nStore,
  useTranslationsSnapshot,
} from '../../i18n-store/useI18nStore';
import { getLiveSwitch } from '../../utils/liveSwitch';
import { renderPreparedT } from '../../utils/rendering/renderPipeline.rsc';
import { prepareT, type TProps } from '../../utils/translation/prepareT.shared';

export function SplicedT(props: TProps): ReactNode {
  return useComputeSplicedT(props);
}

function useComputeSplicedT({
  children: sourceChildren,
  _spliced,
  ...params
}: TProps): ReactNode {
  const locale = useLocale();
  const defaultLocale = useDefaultLocale();
  const enableI18n = useEnableI18n();
  useLiveSwitchVersion();
  const i18nStore = useI18nStore();
  const translationsSnapshot = useTranslationsSnapshot();
  const shouldTranslate =
    enableI18n && getI18nConfig().requiresTranslation({ locale });
  const live = getLiveSwitch();
  const slotLocale = live?.c?.() ?? live?.l?.();
  const useCatalog =
    shouldTranslate && slotLocale !== undefined && slotLocale !== locale;
  const { id, _hash, format, maxChars, requiresReview } = params;
  const context = resolveDerivableText(params.context);
  const prepared = useMemo(
    () =>
      prepareT({
        sourceChildren,
        params: { context, id, _hash, format, maxChars, requiresReview },
        locale,
        shouldTranslate: useCatalog,
      }),
    [
      useCatalog,
      locale,
      sourceChildren,
      context,
      id,
      _hash,
      format,
      maxChars,
      requiresReview,
    ]
  );
  if (prepared.lookup) {
    const catalogTranslation = i18nStore.getTranslateSnapshot(
      prepared.lookup,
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
      hash: prepared.hash,
    });
  }
  const targetJsxChildren =
    typeof _spliced === 'function' ? _spliced() : _spliced;
  return renderPreparedT({
    taggedSourceChildren: prepared.taggedSourceChildren,
    targetJsxChildren,
    locale,
    defaultLocale,
    enableI18n,
    shouldTranslate: shouldTranslate && targetJsxChildren != null,
    hash: prepared.hash,
  });
}
