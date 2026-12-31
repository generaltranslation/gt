<script lang="ts">
  import { useLocale, useSetLocale } from 'gt-svelte';

  const locale = useLocale();
  const setLocale = useSetLocale();
  let failed = $state(false);

  async function change(event: Event) {
    const select = event.currentTarget as HTMLSelectElement;
    failed = false;
    try {
      await setLocale(select.value);
    } catch {
      select.value = locale.current;
      failed = true;
    }
  }
</script>

<select
  aria-label="General Translation locale selector"
  value={locale.current}
  onchange={change}
>
  <option value="en">English</option>
  <option value="fr">Français</option>
</select>
{#if failed}
  <p role="alert">Could not change language</p>
{/if}
