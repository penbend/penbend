<script setup lang="ts">
import { computed } from 'vue';

import type { Field } from '../preview/session';

const props = defineProps<{
    // The file with the tag of the component.
    path: string;
    fields: Field[];
}>();
const owner = computed(() =>
    props.path
        .split('/')
        .at(-1)!
        .replace(/\.\w+$/, ''),
);
</script>

<template>
  <div class="controlled">
    <h4>{{ $t('setBy', { name: owner }) }}</h4>
    <dl>
      <div
        v-for="field in fields"
        :key="field.key"
      >
        <dt
          class="truncate"
          :data-tooltip="field.key"
        >
          {{ field.key }}
        </dt>
        <dd
          class="truncate"
          :class="{ unset: field.initial === undefined }"
          :data-tooltip="field.initial === undefined ? undefined : String(field.initial)"
        >
          {{ field.initial ?? $t('notSet') }}
        </dd>
      </div>
    </dl>
  </div>
</template>

<style scoped>
.controlled {
    min-width: 0;
    font-size: 12px;
    line-height: 1.5;
}
dl {
    margin: 4px 0 0;
}
dl > div {
    display: grid;
    grid-template-columns: minmax(0, 35%) minmax(0, 1fr);
    align-items: center;
    min-height: 25px;
}
dt, .unset {
    color: var(--subtle-ui);
}
dd {
    margin: 0;
    user-select: text;
}
</style>
