<script setup lang="ts">
// The artwork of Penbend: the logo leaves a trail of its own outline. The trail starts outside
// the picture, so it also reaches the edge of a wide panel.
const outline =
    'M -186 1036 L -186 823.103 C -186 760.127 -160.984 699.732 -116.453 655.2 L 86.7473 452 L 173.385 452 C 301.736 452 398 548.264 398 670.198 C 398 798.549 295.319 894.813 166.967 894.813 L 12.9451 894.813 L 154.132 753.626 C 211.89 753.626 250.396 721.538 250.396 670.198 C 250.396 631.692 218.308 593.187 173.385 593.187 L 154.132 593.187 L -12.0771 759.396 C -28.9297 776.248 -38.3956 799.101 -38.3956 822.93 L -38.3956 888.396 Z';
const first = -22;
const last = 27;
const steps = Array.from({ length: last - first + 1 }, (_, index) => first + index);
</script>
<template>
  <svg
    aria-hidden="true"
    fill="none"
    viewBox="0 -88 1200 1200"
  >
    <path
      v-for="step in steps"
      :key="step"
      :class="{ front: step === last }"
      :d="outline"
      :style="{ '--step': step }"
    />
  </svg>
</template>
<style scoped>
svg {
    overflow: visible;
}
path {
    --from: -22;
    transform: translate(calc(var(--step) * 28px), calc(var(--step) * -13px));
    fill: var(--color-violet);
    stroke: var(--color-accent);
    stroke-width: 2.1;
}
.front {
    fill: var(--color-accent);
}
@media (prefers-reduced-motion: no-preference) {
    path {
        animation: unfold 1.7s cubic-bezier(0.16, 1, 0.3, 1) backwards;
    }
    @keyframes unfold {
        from {
            transform: translate(calc(var(--from) * 28px), calc(var(--from) * -13px));
        }
    }
}
</style>
