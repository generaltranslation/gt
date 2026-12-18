<!--
  @component
  Translates its children. The gt-svelte preprocessor must run on every
  component that uses `<T>`: it precomputes the translation hash and turns
  each child element and variable into a snippet `<T>` can rearrange.

  ```svelte
  <T context="Greeting">Hello, <b><Var>{name}</Var></b>!</T>
  ```
-->

<svelte:options preserveWhitespace={false} />

<script lang="ts">
  import type { JsxChildren } from '@generaltranslation/format';
  import { untrack, type Snippet } from 'svelte';
  import GtNodes from './GtNodes.svelte';
  import { lookupJsxTranslation } from '../runtime/lookup';
  import type { GTRuntimeMetadata } from '@generaltranslation/svelte-extractor';
  import {
    validateTarget,
    type GeneratedSnippets,
    type RenderContext,
  } from '../runtime/nodes.js';
  import { setSourceContent } from '../runtime/source';
  import { getGTState } from '../runtime/state.svelte';
  import { warnInvalidTranslation, warnMissingPreprocessor } from '../runtime/warnings';

  type Props = {
    /** Static Svelte markup, variables, and branches to translate. */
    children?: Snippet;
    /** Disambiguates identical content for translators. */
    context?: string;
    /** A stable identifier for the entry. */
    id?: string;
    /** Maximum length of the translation. */
    maxChars?: number;
    /** Whether the translation requires approval before use. */
    requiresReview?: boolean;
    /** @internal Precomputed translation hash. */
    _hash?: string;
    /** @internal Branch metadata. */
    _gtm?: GTRuntimeMetadata;
    /** @internal Serialized children, passed in development only. */
    _source?: JsxChildren;
  } & GeneratedSnippets;

  let {
    children,
    context,
    id,
    maxChars,
    requiresReview,
    _hash,
    _gtm,
    _source,
    ...snippets
  }: Props = $props();

  const state = getGTState();

  if (untrack(() => _hash) === undefined) warnMissingPreprocessor();

  const target = $derived(
    _hash === undefined
      ? undefined
      : lookupJsxTranslation(state, {
          _hash,
          context,
          id,
          maxChars,
          requiresReview,
          _source,
        })
  );

  const renderContext: RenderContext = $derived({
    snippets,
    meta: _gtm ?? {},
    locales: [state.locale],
  });

  const valid = $derived.by(() => {
    if (target === undefined) return false;
    if (validateTarget(target, [''], renderContext)) return true;
    warnInvalidTranslation(_hash);
    return false;
  });

  // Untranslated children render as source content, in the default locale.
  setSourceContent({
    get current() {
      return !valid;
    },
  });
</script>

{#if valid}
  <GtNodes nodes={target} scopes={['']} context={renderContext} />
{:else}
  {@render children?.()}
{/if}
