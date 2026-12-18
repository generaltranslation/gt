<script lang="ts">
  import { useGT, msg, useMessages } from 'gt-svelte';
  const t = useGT();
  const m = useMessages();
  const items = [msg({ context: 'list' })`First item`, msg({ context: 'list' })`Second item`];
</script>

<p class="concat">{t`Hello world`}</p>
<p class="max">{t({ maxChars: -12 })`Short`}</p>
<p class="string">{t`Literal {braces}`}</p>
{#each items as item}<p class="item">{m(item)}</p>{/each}
