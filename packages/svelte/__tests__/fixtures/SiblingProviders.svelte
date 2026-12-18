<script lang="ts">
  import { GTProvider } from 'gt-svelte';
  import Strings from './Strings.svelte';

  let { translations }: { translations: Record<string, string> } = $props();
</script>

<GTProvider locale="fr" {translations}><Strings /></GTProvider>
<GTProvider locale="fr" translations={{}}><Strings /></GTProvider>
