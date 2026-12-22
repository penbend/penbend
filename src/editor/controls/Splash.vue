<script setup lang="ts">
import Wordmark from './Wordmark.vue';

// One screen can replace another while the app starts. The shared clock keeps the
// shimmer in the same place.
const delay = -performance.now() + 'ms';
</script>

<template>
  <div
    :aria-label="$t('openingPenbend')"
    class="fixed inset-0 z-50 grid place-items-center bg-canvas"
    data-ui="splash"
    role="status"
  >
    <Wordmark
      :style="{ '--delay': delay }"
      aria-hidden="true"
      class="logo relative overflow-hidden text-5xl"
      icon-only
    />
  </div>
</template>

<style scoped>
.logo {
    --brand-mark: color-mix(in srgb, white, var(--color-canvas));
}
@media (prefers-reduced-motion: no-preference) {
    .logo {
        --brand-mark: white;
    }

    /* A cover in the page color dims the logo, except below its clear band. Only
       the cover moves, so the shimmer continues while the previews load. */
    .logo::after {
        --cover: color-mix(in srgb, var(--color-canvas), transparent);
        position: absolute;
        inset: 0 auto 0 -300%;
        width: 400%;
        background: linear-gradient(90deg, var(--cover) 35%, transparent 50%, var(--cover) 65%) 0 0 /
            50% 100%;
        content: '';
        animation: shimmer 1.6s linear var(--delay) infinite;
    }
    @keyframes shimmer {
        to {
            transform: translateX(50%);
        }
    }
}
</style>
