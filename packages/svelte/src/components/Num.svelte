<!--
  @component
  Formats a number for the active locale. Pass it as `value` or as the
  only child, `<Num>{count}</Num>`. Inside `<T>`, it is a variable.

  ```svelte
  <T>You have <Num value={count} /> messages</T>
  ```
-->

<svelte:options preserveWhitespace={false} />

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { getI18nConfig } from 'gt-i18n/internal';
  import { getFormatLocales } from '../runtime/format';
  import { useContentLocale } from '../runtime/source';

  let {
    value,
    options = {},
  }: {
    /** Numeric value to format. */
    value?: number | bigint | null | undefined;
    /**
     * The value as a single `{expression}` child, as in gt-react. The
     * gt-svelte preprocessor passes it as `value`.
     */
    children?: Snippet;
    /** Intl.NumberFormat formatting options.
     * @defaultValue {}
     */
    options?: Intl.NumberFormatOptions;
    /** Name shown to translators. Must be a static string. */
    name?: string;
  } = $props();

  const contentLocale = useContentLocale();
  const formatted = $derived(
    value == null
      ? null
      : getI18nConfig().formatNum(value, {
          locales: getFormatLocales(contentLocale.current),
          ...options,
        })
  );
</script>

{formatted ?? ''}
