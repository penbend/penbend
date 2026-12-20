<script setup lang="ts">
import {
    AlignHorizontalJustifyCenter,
    AlignHorizontalJustifyEnd,
    AlignHorizontalJustifyStart,
    AlignVerticalJustifyCenter,
    AlignVerticalJustifyEnd,
    AlignVerticalJustifyStart,
    Copy,
    Trash2,
} from '@lucide/vue';

import { ToolButton } from '../../ui';

defineProps<{ count: number }>();
const emit = defineEmits<{
    align: [axis: 'x' | 'y', fraction: number];
    duplicate: [];
    remove: [];
}>();
const actions = [
    ['Left', 'x', 0, AlignHorizontalJustifyStart],
    ['Horizontal centers', 'x', 0.5, AlignHorizontalJustifyCenter],
    ['Right', 'x', 1, AlignHorizontalJustifyEnd],
    ['Top', 'y', 0, AlignVerticalJustifyStart],
    ['Vertical centers', 'y', 0.5, AlignVerticalJustifyCenter],
    ['Bottom', 'y', 1, AlignVerticalJustifyEnd],
] as const;
</script>
<template>
  <section class="multi-properties">
    <div class="row">
      <strong class="grow">{{ count }} {{ $t('layersSelected') }}</strong>
      <ToolButton
        variant="icon"
        :tooltip="$t('duplicateSelection')"
        @click="emit('duplicate')"
      >
        <Copy />
      </ToolButton>
      <ToolButton
        variant="icon"
        :tooltip="$t('deleteSelection')"
        @click="emit('remove')"
      >
        <Trash2 />
      </ToolButton>
    </div>
    <div class="row align-tools">
      <ToolButton
        v-for="[name, axis, fraction, icon] in actions"
        :key="name"
        variant="icon"
        :tooltip="'Align ' + name.toLowerCase()"
        @click="emit('align', axis, fraction)"
      >
        <component :is="icon" />
      </ToolButton>
    </div>
  </section>
</template>
<style scoped>
.align-tools {
    margin-top: 10px;
    justify-content: space-between;
}
.align-tools button {
    flex: 1;
    justify-content: center;
    background: var(--surface);
}
.align-tools button:hover {
    background: var(--active);
}
.align-tools button:nth-child(4) {
    margin-left: 8px;
}
</style>
