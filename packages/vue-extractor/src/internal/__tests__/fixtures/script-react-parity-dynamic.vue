<script setup lang="ts">
import { msg, useGT, useMessages } from 'gt-vue';

const t = useGT();
const messages = useMessages();
const runtimeValue = String(Date.now());

void t({ maxChars: runtimeValue })`Dynamic length`;
messages(runtimeValue);

void t({ context: runtimeValue })`Dynamic options`;

msg?.('Optional direct msg');

function receivesTranslator(translator: typeof t) {
  return translator`Passed callback`;
}
void receivesTranslator;

const conditional = Date.now() > 0 ? t : String;
void conditional`Conditional callback`;
</script>
