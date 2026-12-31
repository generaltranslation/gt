import { useGTContext } from '../../context/context';
import { useTranslate } from '../../hooks/external-store';
import { isDevHotReloadEnabled } from 'gt-i18n/internal';
import { useRef, type ReactNode } from 'react';
import { renderPreparedT } from '../../utils/rendering/renderPipeline.rsc';
import type { TProps } from '../../utils/translation/prepareT.shared';
import { usePrepareT } from '../../utils/translation/usePrepareT';

export function T_Dev(props: TProps): ReactNode {
  return useComputeT(props);
}

export function GtInternalTranslateJsx_Dev(props: TProps): ReactNode {
  return useComputeT(props);
}

function useComputeT({
  children: sourceChildren,
  ...params
}: TProps): ReactNode {
  const prepared = usePrepareT({ sourceChildren, params });
  const targetJsxChildren = useTranslate(prepared.lookup);
  const context = useGTContext();
  const prev = useRef<ReactNode | null>(null);
  // Keep the previous translation during hot reload, never in a source-only fallback.
  if (
    context?.translationsSnapshot !== null &&
    isDevHotReloadEnabled() &&
    targetJsxChildren == null &&
    prev.current != null &&
    prepared.shouldTranslate
  ) {
    return prev.current;
  }

  const result = renderPreparedT({ ...prepared, targetJsxChildren });
  prev.current = context?.translationsSnapshot === null ? null : result;
  return result;
}
