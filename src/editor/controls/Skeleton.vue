<script setup lang="ts">
import Shimmer from './Shimmer.vue';
</script>

<template>
  <div
    aria-hidden="true"
    class="pointer-events-none rounded-control bg-quiet/20"
    data-ui="skeleton"
  >
    <Shimmer />
  </div>
</template>

<style scoped>
/* Skip the placeholder entirely when the content is ready almost immediately. */
[data-ui='skeleton'] {
    --shimmer-light: color-mix(in srgb, var(--color-quiet) 38%, transparent);
    position: relative;
    overflow: hidden;
    animation: reveal 160ms ease-out 180ms backwards;
}
@keyframes reveal {
    from {
        opacity: 0;
    }
}
</style>
