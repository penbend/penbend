<script setup lang="ts">
import type { Layer } from '../core/model';
import type { Canvas } from './canvas/useCanvas';

interface Props {
    box: Layer;
    supportsHug: Canvas['supportsHug'];
}

const props = defineProps<Props>();
const corners = ['n', 'e', 's', 'w', 'nw', 'ne', 'se', 'sw'];

function cornerTitle(corner: string): string | undefined {
    if (! props.supportsHug(props.box, corner)) {
        return;
    }

    const freeFrame = props.box.kind === 'frame' && props.box.layout === 'free';

    return freeFrame ? 'Double-click to fit children' : 'Double-click to hug contents';
}

function cornerOffset(corner: string, start: string, end: string): string {
    if (corner.includes(start)) {
        return '0';
    }

    return corner.includes(end) ? '100%' : '50%';
}
</script>

<template>
  <div
    v-for="corner in corners"
    :key="corner"
    :class="{ edge: corner.length === 1, vertical: corner === 'w' || corner === 'e' }"
    class="corner"
    :data-corner="corner"
    :title="cornerTitle(corner)"
    :style="{
      left: cornerOffset(corner, 'w', 'e'),
      top: cornerOffset(corner, 'n', 's'),
      cursor: corner + '-resize',
    }"
  />
</template>
