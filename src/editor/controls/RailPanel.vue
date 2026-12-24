<script setup lang="ts">
import { type Component, nextTick, ref, useId, useTemplateRef, watch } from 'vue';

import Popover from './Popover.vue';
import ToolButton from './ToolButton.vue';

// A button in the rail that opens a panel next to it.
defineProps<{ label: string; icon: Component }>();
const emit = defineEmits<{ open: [] }>();
const id = useId();
const open = ref(false);
const trigger = useTemplateRef('trigger');
const popover = useTemplateRef('popover');

watch(open, async (visible) => {
    if (! visible) {
        return;
    }

    emit('open');
    await nextTick();
    popover.value?.panel?.focus({ preventScroll: true });
});

function close(): void {
    open.value = false;
}

defineExpose({ close });
</script>

<template>
  <ToolButton
    ref="trigger"
    :aria-controls="id"
    :aria-expanded="open"
    :class="{ on: open }"
    :popovertarget="id"
    :tooltip="label"
    aria-haspopup="dialog"
    variant="icon"
    @click.prevent="open = !open"
  >
    <component :is="icon" />
  </ToolButton>
  <!-- The rail sets the size of each button inside it, so the panel is outside the rail. -->
  <Teleport
    to=".studio"
    defer
  >
    <Popover
      :id="id"
      ref="popover"
      v-model="open"
      :anchor="trigger?.$el"
      :aria-label="label"
      class="w-90 outline-none"
      placement="side"
      tabindex="-1"
    >
      <div
        v-if="open"
        class="grid gap-3 p-1 text-caption"
      >
        <h4>{{ label }}</h4>
        <slot />
      </div>
    </Popover>
  </Teleport>
</template>
