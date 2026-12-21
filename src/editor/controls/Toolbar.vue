<script setup lang="ts">
import { shallowRef } from 'vue';

import Tooltip from './Tooltip.vue';

defineProps<{ vertical?: boolean }>();

// Keep native title tooltips for pointers. Show the same shortcuts on keyboard focus.
const focused = shallowRef<HTMLButtonElement>();

function hint(event: FocusEvent): void {
    const button = event.target;

    if (button instanceof HTMLButtonElement && button.title && button.matches(':focus-visible')) {
        focused.value = button;
    }
}

function dismiss(event: KeyboardEvent): void {
    if (! focused.value) {
        return;
    }

    focused.value = undefined;
    event.stopPropagation();
}
</script>
<template>
  <div
    :class="vertical ? 'rail' : 'float row'"
    data-ui="toolbar"
    role="group"
    @focusin="hint"
    @focusout="focused = undefined"
    @keydown.esc="dismiss"
    @pointerdown="focused = undefined"
  >
    <slot />
    <Tooltip
      v-if="focused"
      :key="focused.title"
      :anchor="focused"
      :side="vertical ? 'right' : 'top'"
    >
      {{ focused.title }}
    </Tooltip>
  </div>
</template>
