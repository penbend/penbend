<script setup lang="ts">
import { Monitor, Smartphone, Tablet } from '@lucide/vue';

import { SegmentedControl, ToolButton } from '../controls';

const width = defineModel<number>({ required: true });
const sizes = [
    { width: 390, icon: Smartphone },
    { width: 768, icon: Tablet },
    { width: 1440, icon: Monitor },
];
</script>

<template>
  <SegmentedControl>
    <ToolButton
      v-for="size in sizes"
      :key="size.width"
      :active="width === size.width"
      @click="width = size.width"
    >
      <component :is="size.icon" />{{ size.width }}
    </ToolButton>
  </SegmentedControl>
</template>

<style scoped>
.tabs button {
    flex: 1;
}
</style>
