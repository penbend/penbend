<script setup lang="ts">
// A light that moves over its parent, in the colors --shimmer-light and --shimmer-edge. The shared
// clock keeps all of them in step, also when one screen replaces another.
const delay = -performance.now() + 'ms';
</script>

<template>
  <div
    :style="{ '--delay': delay }"
    aria-hidden="true"
    class="shimmer"
  />
</template>

<style scoped>
.shimmer {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border-radius: inherit;
    pointer-events: none;
}
@media (prefers-reduced-motion: no-preference) {
    /* Only this band moves, so it continues while the previews load. */
    .shimmer::after {
        --edge: var(--shimmer-edge, transparent);
        position: absolute;
        inset: 0 auto 0 -300%;
        width: 400%;
        background: linear-gradient(
                90deg,
                var(--edge) 35%,
                var(--shimmer-light, transparent) 50%,
                var(--edge) 65%
            )
            0 0 / 50% 100%;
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
