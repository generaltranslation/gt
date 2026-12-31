<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import type GTProvider from './GTProvider.svelte';

  let { children }: ComponentProps<typeof GTProvider> = $props();
</script>

{@render children?.()}
