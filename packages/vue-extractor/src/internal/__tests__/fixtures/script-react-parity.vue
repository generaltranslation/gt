<script setup lang="ts">
import {
  T as ImportedT,
  msg as importedMsg,
  useGT as createGT,
  useMessages as createMessages,
} from 'gt-vue';

type Translator = ReturnType<typeof createGT>;

const hookAlias = createGT;
const translate = hookAlias();
const firstAlias = translate;
const secondAlias = (firstAlias as Translator)!;

void secondAlias`Hello, Vue parity`;

const stableMessage = importedMsg;
const title = stableMessage('Aliased msg');

const messages = createMessages();
messages(title);

void (hookAlias as typeof createGT)()`Wrapped direct hook call`;

// oxlint-disable-next-line prefer-const -- exercises a post-declaration object assignment flow
let objectAssigned: Translator;
({ translator: objectAssigned } = { translator: createGT() });
void objectAssigned`Object assignment flow`;

// oxlint-disable-next-line prefer-const -- exercises a post-declaration array assignment flow
let arrayAssigned: Translator;
[arrayAssigned] = [createGT()];
void arrayAssigned`Array assignment flow`;

const LocalT = (ImportedT as typeof ImportedT)!;

{
  const importedMsg = String;
  importedMsg('Shadowed local binding');
}

function shadowParameter(importedMsg: typeof stableMessage) {
  return importedMsg('Shadowed parameter binding');
}
void shadowParameter;

let mutableMessage = importedMsg;
mutableMessage = ((source: string) => source) as typeof importedMsg;
mutableMessage('Reassigned alias');
</script>

<template>
  <LocalT>Wrapped component alias</LocalT>
</template>
