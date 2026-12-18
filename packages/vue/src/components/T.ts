import { defineComponent, getCurrentInstance } from 'vue';
import {
  createTranslationIdentityCache,
  readRawTChildren,
  translateVueChildren,
} from '../rendering/translateVueChildren';
import { useGTState } from '../runtime/state';
import { asFragmentRoot, withGTMetadata } from './utils';

type TProps = {
  /** @internal Compile-time hash inserted by GT tooling. */
  _hash?: string;
  /** @internal React-compatible alias accepted for compiler output. */
  $context?: string;
  /** @internal React-compatible alias accepted for compiler output. */
  $id?: string;
  /** @internal React-compatible alias accepted for compiler output. */
  $maxChars?: number;
  /** @internal React-compatible alias accepted for compiler output. */
  $requiresReview?: boolean;
  /** Static context string included in the content hash to disambiguate identical source content. */
  context?: string;
  /** Deprecated custom message ID retained for React API compatibility; ignored for catalog lookup. */
  id?: string;
  /** Maximum translated character count hint supplied to translation tooling. */
  maxChars?: number;
  /** Marks the entry as requiring human review approval before publication. */
  requiresReview?: boolean;
};

type TCompilerAliases = Pick<
  TProps,
  '$context' | '$id' | '$maxChars' | '$requiresReview'
>;

/**
 * Translates rich content from its default slot with the active locale's
 * catalog. Missing entries render the source slot, and loaded catalogs or
 * locale changes trigger a reactive rerender.
 *
 * Wrap runtime values in {@link Var}; `T` does not interpolate string
 * placeholders or process ICU syntax.
 *
 * @example
 * ```vue
 * <T context="welcome">
 *   Hello, <Var>{{ name }}</Var>!
 * </T>
 * ```
 */
export const T = /* @__PURE__ */ withGTMetadata<TProps>(
  /* @__PURE__ */ defineComponent({
    inheritAttrs: false,
    name: 'T',
    props: {
      /** @internal Compile-time hash inserted by GT tooling. */
      _hash: String,
      /** Translation context used to disambiguate identical source content. */
      context: String,
      /** Deprecated custom message ID retained for React API compatibility. */
      id: String,
      /** Maximum translated character count supplied to translation tooling. */
      maxChars: Number,
      /** Whether a human should review the translation. */
      requiresReview: Boolean,
    },
    setup(props, { attrs, slots }) {
      const state = useGTState();
      const instance = getCurrentInstance();
      // Translation IDs can reorder or repeat source VNodes. Stable Symbols
      // preserve component identity without colliding with user-provided keys.
      const identityCache = createTranslationIdentityCache();
      return () =>
        asFragmentRoot(
          translateVueChildren(
            instance
              ? readRawTChildren(instance.vnode, slots)
              : slots.default?.(),
            state,
            {
              ...props,
              ...readCompilerAliases(attrs),
            },
            identityCache
          )
        );
    },
  }),
  'translate-client'
);

/** Normalizes compiler aliases that remain undeclared Vue attributes. */
function readCompilerAliases(attrs: Record<string, unknown>): TCompilerAliases {
  const maxChars = attrs.$maxChars ?? attrs['$max-chars'];
  const requiresReview = attrs.$requiresReview ?? attrs['$requires-review'];
  return {
    ...(typeof attrs.$context === 'string' && {
      $context: attrs.$context,
    }),
    ...(typeof attrs.$id === 'string' && { $id: attrs.$id }),
    ...(typeof maxChars === 'number' && { $maxChars: maxChars }),
    ...((requiresReview === '' || typeof requiresReview === 'boolean') && {
      $requiresReview: requiresReview === '' ? true : requiresReview,
    }),
  };
}
