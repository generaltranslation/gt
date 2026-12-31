<script setup lang="ts">
import { T, T as T2, msg, useGT, useMessages } from 'gt-vue';

type GTFunction = ReturnType<typeof useGT>;
const t = useGT() as GTFunction;
const m = useMessages();
const LocalT = T as typeof T;

void t`AB`;
void t({ context: 'typed' })`Typed context`;
const title = msg({ context: 'deferred' })`Deferred message`;
m(title);
void useGT()`Direct hook call`;
void t!`Non-null call`;

// oxlint-disable-next-line prefer-const -- exercises a post-declaration assignment flow
let assigned;
assigned = useGT();
void assigned`Assigned hook result`;

const [arrayGT] = [useGT()];
void arrayGT`Array destructured hook result`;
const { objectGT } = { objectGT: useGT() };
void objectGT`Object destructured hook result`;

let reassigned = msg;
reassigned = String;
reassigned('Not a GT message');
</script>

<template>
  <LocalT>Typed component alias</LocalT>
  <t-2>Digit component alias</t-2>
</template>
