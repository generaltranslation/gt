import type {
  Variable,
  GTProp,
  VariableType,
} from '@generaltranslation/format';
import type { GTConfig } from 'generaltranslation';
import React from 'react';

type InjectionType = 'automatic' | 'manual';

/** What `addGTIdentifier()` records on an element of a `<T>`'s children. */
export type GTTag = {
  id: number;
  injectionType: InjectionType;
} & (
  | { transformation?: 'fragment' | 'derive' }
  | { transformation: 'variable'; variableType: VariableType }
  | {
      transformation: 'select' | 'plural' | 'ordinal';
      branches?: Record<string, TaggedChildren>;
    }
);
export type TaggedElementProps = Record<string, unknown> & {
  /** Absent below a variable, whose children `addGTIdentifier()` leaves untagged. */
  'data-_gt'?: GTTag;
  children?: TaggedChildren;
  n?: number;
  key?: React.Key;
};
export type TaggedElement = React.ReactElement<TaggedElementProps>;
export type TaggedChild =
  | Exclude<React.ReactNode, React.ReactElement>
  | TaggedElement;
export type TaggedChildren = TaggedChild[] | TaggedChild;

// ----- TRANSLATION ----- //

/**
 * Translated content types
 * TODO: move these types to JsxElement etc from @generaltranslation/format
 * remember to omit the t property (tag name) from the translated element
 */
export type TranslatedElement = {
  i?: number;
  d?: GTProp;
  c?: TranslatedChildren;
};
type TranslatedChild = TranslatedElement | string | Variable;
/** Like `JsxChildren`, a stored translation can hold `null` or a boolean. */
export type TranslatedChildren =
  | boolean
  | null
  | TranslatedChild
  | TranslatedChild[];

export type RelativeTimeFormatOptions = Intl.RelativeTimeFormatOptions & {
  /** Explicit relative time unit overriding automatic unit selection. */
  unit?: Intl.RelativeTimeFormatUnit;
  /** Reference Date used to compute the relative offset; defaults to the current time. */
  baseDate?: Date;
};
export type VariableProps = {
  /** Whether the variable was automatically injected by the compiler */
  variableType: VariableType;
  variableValue: unknown;
  variableOptions:
    | Intl.NumberFormatOptions
    | Intl.DateTimeFormatOptions
    | RelativeTimeFormatOptions
    | undefined;
  variableId: number;
  injectionType: InjectionType;
};

export type RenderVariable = ({
  variableType,
  variableValue,
  variableOptions,
  locales,
  injectionType,
}: Omit<VariableProps, 'variableId'> & {
  locales: [string, ...string[]];
}) => React.ReactNode;

export type RenderMethod = NonNullable<GTConfig['renderSettings']>['method'];
