import { useMemo } from 'react';
import { useEnableI18n, useLocale } from '../../hooks/condition-store';
import { useDefaultLocale } from '../../hooks/i18n-config';
import { getI18nConfig, resolveDerivableText } from 'gt-i18n/internal';
import {
  prepareT,
  prepareTaggedSourceChildren,
  type JsxTranslationOptions,
  type PreparedT,
} from './prepareT.shared';
import { idTaggingEnabled } from './resolveTagHash';
import type { ReactNode } from 'react';
import type { TaggedChildren } from '../types';

type UsePrepareTResult = {
  taggedSourceChildren: TaggedChildren;
  sourceJsxChildren: PreparedT['sourceJsxChildren'] | undefined;
  targetOptions: PreparedT['targetOptions'] | undefined;
  defaultLocale: string;
  locale: string;
  enableI18n: boolean;
  shouldTranslate: boolean;
};

function usePrepareT({
  sourceChildren,
  params,
}: {
  sourceChildren: ReactNode;
  params: JsxTranslationOptions;
}): UsePrepareTResult {
  const locale = useLocale();
  const enableI18n = useEnableI18n();
  const defaultLocale = useDefaultLocale();
  const shouldTranslate =
    enableI18n && getI18nConfig().requiresTranslation({ locale });
  const needsLookupOrTag = shouldTranslate || idTaggingEnabled();
  // The component passes a new params object on every render, and derive() a
  // new placeholder.
  const { id, _hash, format, maxChars, requiresReview } = params;
  const context = resolveDerivableText(params.context);
  const prepared = useMemo(() => {
    if (!needsLookupOrTag) {
      return {
        taggedSourceChildren: prepareTaggedSourceChildren(sourceChildren),
        sourceJsxChildren: undefined,
        targetOptions: undefined,
      };
    }
    return prepareT({
      sourceChildren,
      params: { context, id, _hash, format, maxChars, requiresReview },
      locale,
    });
  }, [
    needsLookupOrTag,
    locale,
    sourceChildren,
    context,
    id,
    _hash,
    format,
    maxChars,
    requiresReview,
  ]);

  return {
    defaultLocale,
    enableI18n,
    locale,
    shouldTranslate,
    ...prepared,
  };
}

export { usePrepareT };
