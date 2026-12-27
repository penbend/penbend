<script setup lang="ts">
import Shimmer from './Shimmer.vue';
import Wordmark from './Wordmark.vue';
</script>

<template>
  <div
    :aria-label="$t('openingPenbend')"
    class="fixed inset-0 z-50 grid place-items-center bg-canvas"
    data-ui="splash"
    role="status"
  >
    <div
      aria-hidden="true"
      class="logo relative overflow-hidden"
    >
      <Wordmark
        class="text-5xl"
        icon-only
      />
      <Shimmer />
    </div>
  </div>
</template>

<style scoped>
.logo {
    --brand-mark: color-mix(in srgb, white, var(--color-canvas));
}
@media (prefers-reduced-motion: no-preference) {
    /* A cover in the page color dims the logo, except below its clear band. */
    .logo {
        --brand-mark: white;
        --shimmer-edge: color-mix(in srgb, var(--color-canvas), transparent);
    }
}
</style>
