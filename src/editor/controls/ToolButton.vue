<script setup lang="ts">
import { inject } from 'vue';

import { hintKey } from './hints';

withDefaults(
    defineProps<{
        type?: 'button' | 'submit' | 'reset';
        variant?: 'primary' | 'item' | 'icon';
        active?: boolean;
        tooltip?: string;
    }>(),
    { type: 'button', active: undefined },
);
const hinted = inject(hintKey, false);
</script>

<template>
  <button
    :aria-description="hinted && variant !== 'icon' ? tooltip : undefined"
    :aria-label="variant === 'icon' ? tooltip : undefined"
    :aria-pressed="active"
    :class="[variant, { on: active }]"
    :data-tooltip="hinted ? tooltip : undefined"
    :title="hinted ? undefined : tooltip"
    :type="type"
    data-ui="tool"
  >
    <slot />
  </button>
</template>
