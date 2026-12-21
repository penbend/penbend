<script setup lang="ts">
defineProps<{ depth: number; disabled?: boolean }>();
</script>
<template>
  <div
    :class="{ unavailable: disabled }"
    :style="{ paddingLeft: Math.min(depth, 10) * 12 + 'px' }"
    class="tree-line"
    data-ui="tree-row"
  >
    <slot />
  </div>
</template>
