import { addGTIdentifier } from '../internal/addGTIdentifier';
import { removeInjectedT } from '../internal/removeInjectedT';
import { writeChildrenAsObjects } from '../internal/writeChildrenAsObjects';
import {
  hashContent,
  resolveDerivableText,
  type DerivableText,
  type JsxLookupOptions,
} from 'gt-i18n/internal';
import type { JsxChildren } from '@generaltranslation/format';
import type { ReactNode } from 'react';
import type { TranslateLookup } from '../../i18n-store/storeTypes';
import type { RenderPreparedTParams } from '../rendering/renderPreparedT.shared';
import type { TaggedChildren } from '../types';
import { idTaggingEnabled, resolveTagHash } from './resolveTagHash';

// Pure preparation logic shared by the hook wrapper (usePrepareT) and the RSC
// code path. This module must stay free of hook/context imports so it can be
// reached from the components-rsc entrypoint.

type StripDollarPrefix<T> = {
  [K in keyof T as K extends `$${infer Rest}` ? Rest : K]: T[K];
};

type JsxTranslationOptions = Omit<
  StripDollarPrefix<JsxLookupOptions>,
  'context'
> & {
  context?: DerivableText;
  /** The target locale's children, spliced in by the compiler; `null` renders the source. */
  _spliced?: JsxChildren | null | (() => JsxChildren | null);
};

type TargetOptions = JsxLookupOptions & {
  $format: 'JSX';
  $locale: string;
};

type PreparedT = {
  taggedSourceChildren: TaggedChildren;
  sourceJsxChildren: JsxChildren;
  targetOptions: TargetOptions;
  lookup: TranslateLookup<JsxChildren>;
  hash: string | undefined;
};

type PreparedSourceT = {
  taggedSourceChildren: TaggedChildren;
  lookup: undefined;
  hash: string | undefined;
};

type PrepareTArgs = {
  sourceChildren: ReactNode;
  params: JsxTranslationOptions;
  locale: string;
};

type RenderPreparedT = (params: RenderPreparedTParams) => ReactNode;

type TProps = {
  children: ReactNode;
} & JsxTranslationOptions;

type ResolvedTProps = TProps & {
  _locale: string;
  _enableI18n: boolean;
  _renderPreparedT?: RenderPreparedT;
};

function prepareT(args: PrepareTArgs & { shouldTranslate?: true }): PreparedT;
function prepareT(
  args: PrepareTArgs & { shouldTranslate: false }
): PreparedSourceT;
function prepareT(
  args: PrepareTArgs & { shouldTranslate?: boolean }
): PreparedT | PreparedSourceT;
function prepareT({
  sourceChildren,
  params,
  locale,
  shouldTranslate = true,
}: PrepareTArgs & { shouldTranslate?: boolean }): PreparedT | PreparedSourceT {
  const taggedSourceChildren = prepareTaggedSourceChildren(sourceChildren);
  if (!shouldTranslate) {
    let hash: string | undefined;
    if (idTaggingEnabled()) {
      hash =
        params._hash ??
        hashContent(
          prepareSourceJsxChildren(taggedSourceChildren),
          prepareTargetOptions({
            options: normalizeParameters(params),
            locale,
          })
        );
    }

    return {
      taggedSourceChildren,
      lookup: undefined,
      hash,
    };
  }

  const sourceJsxChildren = prepareSourceJsxChildren(taggedSourceChildren);
  const options = normalizeParameters(params);
  const targetOptions = prepareTargetOptions({ options, locale });

  // Caches the id-tagging hash onto targetOptions.$_hash so the lookup reuses it.
  resolveTagHash(sourceJsxChildren, targetOptions);

  return {
    taggedSourceChildren,
    sourceJsxChildren,
    targetOptions,
    lookup: {
      locale,
      content: sourceJsxChildren,
      options: targetOptions,
    },
    hash: targetOptions.$_hash,
  };
}

function prepareTaggedSourceChildren(
  sourceChildren: ReactNode
): TaggedChildren {
  if (typeof sourceChildren === 'string') return sourceChildren;
  return addGTIdentifier(removeInjectedT(sourceChildren));
}

function prepareSourceJsxChildren(
  taggedSourceChildren: TaggedChildren
): JsxChildren {
  if (typeof taggedSourceChildren === 'string') return taggedSourceChildren;
  return writeChildrenAsObjects(taggedSourceChildren);
}

function prepareTargetOptions({
  options,
  locale,
}: {
  options: JsxLookupOptions & { $format: 'JSX' };
  locale: string;
}): JsxLookupOptions & {
  $format: 'JSX';
  $locale: string;
} {
  return { ...options, $locale: locale };
}

function normalizeParameters(
  parameters: JsxTranslationOptions
): JsxLookupOptions & { $format: 'JSX' } {
  return {
    ...parameters,
    $format: 'JSX',
    $context: resolveDerivableText(parameters.context),
    $id: parameters.id,
    $_hash: parameters._hash,
    $maxChars: parameters.maxChars,
    $requiresReview: parameters.requiresReview,
  };
}

export { prepareSourceJsxChildren, prepareT, prepareTaggedSourceChildren };
export type {
  JsxTranslationOptions,
  PreparedSourceT,
  PreparedT,
  RenderPreparedT,
  ResolvedTProps,
  TProps,
};
