<script setup lang="ts">
withDefaults(
    defineProps<{
        type?: 'button' | 'submit' | 'reset';
        variant?: 'primary' | 'item' | 'icon';
        active?: boolean;
        tooltip?: string;
    }>(),
    { type: 'button', active: undefined },
);
</script>

<template>
  <button
    :aria-label="variant === 'icon' ? tooltip : undefined"
    :aria-pressed="active"
    :class="[variant, { on: active }]"
    :title="tooltip"
    :type="type"
    data-ui="tool"
  >
    <slot />
  </button>
</template>
