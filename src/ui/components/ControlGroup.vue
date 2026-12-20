<script setup lang="ts">
withDefaults(defineProps<{ as?: 'label' | 'span' | 'div' }>(), { as: 'label' });
</script>
<template>
  <component
    :is="as"
    class="field"
    data-ui="group"
  >
    <slot />
  </component>
</template>
