<script setup lang="ts">
import { Maximize2, Minus, Plus, Redo2, Undo2 } from '@lucide/vue';

import { Toolbar, ToolButton } from '../controls';

interface Props {
    canUndo: boolean;
    canRedo: boolean;
    scale: number;
}

defineProps<Props>();

const emit = defineEmits<{
    undo: [step: -1 | 1];
    zoom: [factor: number];
    fit: [];
}>();
</script>

<template>
  <Toolbar :aria-label="$t('canvasControls')">
    <ToolButton
      variant="icon"
      :tooltip="$t('undo')"
      :disabled="!canUndo"
      @click="emit('undo', -1)"
    >
      <Undo2 />
    </ToolButton>
    <ToolButton
      variant="icon"
      :tooltip="$t('redo')"
      :disabled="!canRedo"
      @click="emit('undo', 1)"
    >
      <Redo2 />
    </ToolButton><i />
    <ToolButton
      variant="icon"
      :tooltip="$t('zoomOut')"
      @click="emit('zoom', 0.83)"
    >
      <Minus />
    </ToolButton>
    <ToolButton
      class="w-14"
      :tooltip="$t('fit')"
      @click="emit('fit')"
    >
      {{ Math.round(scale * 100) }}%
    </ToolButton>
    <ToolButton
      variant="icon"
      :tooltip="$t('zoomIn')"
      @click="emit('zoom', 1.2)"
    >
      <Plus />
    </ToolButton>
    <ToolButton
      variant="icon"
      :tooltip="$t('fitAll1')"
      @click="emit('fit')"
    >
      <Maximize2 />
    </ToolButton>
  </Toolbar>
</template>
