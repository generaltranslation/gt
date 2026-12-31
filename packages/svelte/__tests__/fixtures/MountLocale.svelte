<script lang="ts">
  import { onMount } from 'svelte';
  import { useLocale } from 'gt-svelte';

  let { report }: { report: (locale: string) => void } = $props();
  const locale = useLocale();
  onMount(() => {
    report(locale.current);
  });
</script>

<p>{locale.current}</p>
