<script setup lang="ts">
import { CircleAlert } from '@lucide/vue';
</script>

<template>
  <div
    class="flex items-start gap-2.5 rounded-control bg-critical/10 p-3 text-ui wrap-anywhere text-critical"
    data-ui="alert"
    role="alert"
  >
    <CircleAlert
      aria-hidden="true"
      class="mt-0.5 size-5 shrink-0"
    />
    <span><slot /></span>
  </div>
</template>
