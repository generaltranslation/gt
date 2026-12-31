<script lang="ts">
  import { N, Ordinal, Plural, Select, T } from 'gt-svelte';

  let { n }: { n: number } = $props();
</script>

<p><Ordinal {n}><N /></Ordinal></p>
<p><T><Plural n={7}><N />/<Ordinal {n}><Select value="show">{#snippet show()}<N />{/snippet}hidden</Select></Ordinal>/<N /></Plural></T></p>
