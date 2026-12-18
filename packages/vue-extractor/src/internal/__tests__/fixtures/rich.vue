<script lang="ts">
import { msg } from 'gt-vue';

export const normalMessage = msg({ context: 'normal' })`Normal {literal}`;
</script>

<script setup lang="ts">
import {
  Select,
  Currency,
  DateTime as When,
  Num,
  Plural,
  T as Translate,
  Var as Value,
  msg as defineMessage,
  useGT as useTranslate,
  useMessages,
} from 'gt-vue';

const t = useTranslate();
const m = useMessages();
const alias = t;
const greeting = t({ context: 'greeting' })`Hello {name}`;
const navigation = m(defineMessage('Navigation'));
const list = [
  defineMessage({ context: 'list' })`First`,
  defineMessage({ context: 'list' })`Second`,
];
const aliased = alias`Aliased call`;
function shadowed(t: (strings: TemplateStringsArray) => string) {
  return t`Not a GT call`;
}
</script>

<template>
  <Translate context="hero">
    <p title="Greeting">
      Hello
      <Value>{{ name }}</Value>
      !
    </p>
    <Plural :n="count">
      <template #one>
        one
        <Value>{{ item }}</Value>
      </template>
      fallback
      <Value>{{ item }}</Value>
    </Plural>
    <Select :value="tone" key="stable">
      <template #formal>
        formal
        <Value>{{ name }}</Value>
      </template>
      <template #casual>
        casual
        <Value>{{ name }}</Value>
      </template>
      fallback
      <Value>{{ name }}</Value>
    </Select>
    <b>end</b>
    <Num :value="count" />
    <When :value="date" />
    <Currency :value="cost" />
    <var>native</var>
  </Translate>
  {{ t({ context: 'template' })`Template call` }}
  {{ m(defineMessage({ context: 'encoded' })`Encoded message`) }}
  <p :title="t`Template title`" />
  <Some v-slot="{ t }">{{ t`Shadowed template call` }}</Some>
</template>
