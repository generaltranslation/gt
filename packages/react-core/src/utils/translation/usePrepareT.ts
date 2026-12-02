import { useMemo } from 'react';
import { useEnableI18n, useLocale } from '../../hooks/condition-store';
import { useDefaultLocale } from '../../hooks/i18n-config';
import { getI18nConfig, resolveDerivableText } from 'gt-i18n/internal';
import type { JsxChildren } from '@generaltranslation/format';
import type { TranslateLookup } from '../../i18n-store/storeTypes';
import {
  prepareSourceT,
  prepareT,
  type JsxTranslationOptions,
} from './prepareT.shared';
import type { ReactNode } from 'react';
import type { TaggedChildren } from '../types';

type UsePrepareTResult = {
  taggedSourceChildren: TaggedChildren;
  lookup: TranslateLookup<JsxChildren> | undefined;
  hash: string | undefined;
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
  // The component passes a new params object on every render, and derive() a
  // new placeholder.
  const { id, _hash, format, maxChars, requiresReview } = params;
  const context = resolveDerivableText(params.context);
  const prepared = useMemo(() => {
    const resolvedParams = {
      context,
      id,
      _hash,
      format,
      maxChars,
      requiresReview,
    };
    if (!shouldTranslate) {
      return {
        ...prepareSourceT({
          sourceChildren,
          params: resolvedParams,
          locale,
        }),
        lookup: undefined,
      };
    }
    const { taggedSourceChildren, sourceJsxChildren, targetOptions } = prepareT(
      {
        sourceChildren,
        params: resolvedParams,
        locale,
      }
    );
    return {
      taggedSourceChildren,
      lookup: {
        locale,
        content: sourceJsxChildren,
        options: targetOptions,
      },
      hash: targetOptions.$_hash,
    };
  }, [
    shouldTranslate,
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
