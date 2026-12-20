<template>
  <div
    aria-hidden="true"
    class="pointer-events-none rounded-control bg-quiet/20"
    data-ui="skeleton"
  />
</template>

<style scoped>
/* Skip the placeholder entirely when the content is ready almost immediately. */
[data-ui='skeleton'] {
    animation: reveal 0s 180ms backwards;
}
@keyframes reveal {
    from {
        opacity: 0;
    }
}
@media (prefers-reduced-motion: no-preference) {
    [data-ui='skeleton'] {
        animation: reveal 160ms ease-out 180ms backwards, breathe 1.8s ease-in-out 340ms infinite;
    }
    @keyframes breathe {
        50% {
            opacity: 0.55;
        }
    }
}
</style>
