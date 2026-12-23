<script setup lang="ts">
defineProps<{ vertical?: boolean }>();
</script>
<template>
  <div
    :class="vertical ? 'rail' : 'float row'"
    data-ui="toolbar"
    role="group"
  >
    <slot />
  </div>
</template>
