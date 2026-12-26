<script setup lang="ts">
// The shared clock keeps the light of all placeholders in step, as in the logo of the splash.
const delay = -performance.now() + 'ms';
</script>

<template>
  <div
    :style="{ '--delay': delay }"
    aria-hidden="true"
    class="pointer-events-none rounded-control bg-quiet/20"
    data-ui="skeleton"
  />
</template>

<style scoped>
/* Skip the placeholder entirely when the content is ready almost immediately. */
[data-ui='skeleton'] {
    position: relative;
    overflow: hidden;
    animation: reveal 160ms ease-out 180ms backwards;
}
@keyframes reveal {
    from {
        opacity: 0;
    }
}
@media (prefers-reduced-motion: no-preference) {
    /* Only this band moves, so it continues while the previews load. */
    [data-ui='skeleton']::after {
        --light: color-mix(in srgb, var(--color-quiet) 38%, transparent);
        position: absolute;
        inset: 0 auto 0 -300%;
        width: 400%;
        background: linear-gradient(90deg, transparent 35%, var(--light) 50%, transparent 65%) 0 0 /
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
