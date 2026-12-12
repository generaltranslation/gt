import type { ReactNode } from 'react';
import { renderPreparedT } from '../../utils/rendering/renderPipeline.rsc';
import type { TProps } from '../../utils/translation/prepareT.shared';
import { usePrepareT } from '../../utils/translation/usePrepareT';
import { useLookup } from '../../hooks/lookup';

export function T_Prod(props: TProps): ReactNode {
  return useComputeT(props);
}

export function GtInternalTranslateJsx_Prod(props: TProps): ReactNode {
  return useComputeT(props);
}

function useComputeT({
  children: sourceChildren,
  ...params
}: TProps): ReactNode {
  const prepared = usePrepareT({ sourceChildren, params });
  const targetJsxChildren = useLookup(prepared.lookup);
  return renderPreparedT({ ...prepared, targetJsxChildren });
}
