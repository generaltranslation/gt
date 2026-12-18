<script setup>
import * as GT from 'gt-vue';

const t = GT.useGT();
const LocalT = GT.T;
void t`Namespace hook`;
GT.msg('Namespace message');
void GT['useGT']()`Computed namespace hook`;
GT['msg']('Computed namespace message');
</script>

<template>
  <LocalT>Namespace alias component</LocalT>
  <GT.T>Namespace component</GT.T>
</template>
