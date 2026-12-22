<script setup lang="ts">
withDefaults(defineProps<{ color?: string; size?: number }>(), { size: 16 });
</script>
<template>
  <i
    :style="{ backgroundColor: color, width: size + 'px', height: size + 'px' }"
    aria-hidden="true"
    class="color-chip"
  />
</template>
<style scoped>
.color-chip {
    border-radius: 4px;
    display: block;
    box-shadow: inset 0 0 0 1px var(--swatch-edge);
    flex: none;
}
</style>
