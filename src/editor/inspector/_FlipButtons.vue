<script setup lang="ts">
import { SquareCenterlineDashedHorizontal, SquareCenterlineDashedVertical } from '@lucide/vue';
import { computed } from 'vue';

import { ToolButton } from '../controls';

import type { StyleChanges } from './styleEdits';

const props = defineProps<{ scale?: string }>();
const emit = defineEmits<{ edit: [changes: StyleChanges] }>();

const scales = computed(() => {
    const [x = 1, y = x] = (props.scale ?? '1').replace('none', '1').split(' ').map(Number);

    return [x, y];
});

function flip(axis: number): void {
    const next = scales.value.map((scale, index) => (index === axis ? -scale : scale)).join(' ');
    emit('edit', { scale: next === '1 1' ? 'none' : next });
}
</script>

<template>
  <ToolButton
    variant="icon"
    :aria-pressed="scales[0] < 0"
    :tooltip="$t('flipHorizontal')"
    @click="flip(0)"
  >
    <SquareCenterlineDashedHorizontal />
  </ToolButton>
  <ToolButton
    variant="icon"
    :aria-pressed="scales[1] < 0"
    :tooltip="$t('flipVertical')"
    @click="flip(1)"
  >
    <SquareCenterlineDashedVertical />
  </ToolButton>
</template>
