<!--
  @component
  The count of the nearest `<Plural>` or `<Ordinal>`, formatted as a number.
  A translation can show it in any branch, like `#` in ICU.

  ```svelte
  <Plural n={count} one="One file"><N /> files</Plural>
  ```
-->

<svelte:options preserveWhitespace={false} />

<script lang="ts">
  import { createDiagnosticMessage } from 'generaltranslation/diagnostics';
  import { getRuntimeEnvironment } from 'gt-i18n/internal';
  import Num from './Num.svelte';
  import { usePluralCount } from '../runtime/count';

  const getCount = usePluralCount();
  const count = $derived.by(() => {
    const value = getCount();
    if (value !== undefined) return value;
    const diagnostic = createDiagnosticMessage({
      source: 'gt-svelte',
      severity: 'Error',
      whatHappened: '<N> has no count to show',
      fix: 'Put it in a branch of a <Plural> or <Ordinal> whose n is a number',
    });
    if (getRuntimeEnvironment() === 'development') throw new Error(diagnostic);
    console.error(diagnostic);
    return null;
  });
</script>

<Num value={count} />
