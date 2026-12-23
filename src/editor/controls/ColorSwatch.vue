<script setup lang="ts">
withDefaults(defineProps<{ color?: string; size?: number }>(), { size: 16 });
</script>
<template>
  <i
    :style="{ '--color': color, width: size + 'px', height: size + 'px' }"
    aria-hidden="true"
    class="color-chip"
  />
</template>
<style scoped>
.color-chip {
    background:
        linear-gradient(var(--color), var(--color)),
        repeating-conic-gradient(#8884 0 25%, transparent 0 50%) 0 / 8px 8px;
    border-radius: 4px;
    display: block;
    box-shadow: inset 0 0 0 1px var(--swatch-edge);
    flex: none;
}
</style>
