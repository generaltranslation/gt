import {
  PLURAL_CATEGORIES,
  PLURAL_CATEGORY_NAMES,
} from '@generaltranslation/icu/internal';

export type PluralType = (typeof PLURAL_CATEGORY_NAMES)[number];

const EXACT_PLURAL_PROP = /^_(0|[1-9]\d*)$/;

/**
 * Whether a `<Plural>` prop is a branch: a plural category, or `_N` for the
 * exact number N, since `=N` is not a legal JSX attribute name. `other` is
 * not a prop: it is the children.
 */
export function isAcceptedPluralForm(form: string): boolean {
  return (
    (form !== 'other' && PLURAL_CATEGORIES.has(form)) ||
    EXACT_PLURAL_PROP.test(form)
  );
}

/** How to fix a `<Plural>` prop that is not a branch, for a diagnostic. */
export function getPluralPropFix(prop: string): string {
  switch (prop) {
    case 'singular':
      return 'Write it as the one prop';
    case 'dual':
      return 'Write it as the two prop';
    case 'plural':
      return 'Write it as the children';
    default:
      return 'Write a plural category such as one, or an exact number such as _0';
  }
}

/** The key a `<Plural>` branch prop is stored under: `_0` is ICU's `=0`. */
export function getPluralBranchKey(prop: string): string {
  return EXACT_PLURAL_PROP.test(prop) ? `=${prop.slice(1)}` : prop;
}
