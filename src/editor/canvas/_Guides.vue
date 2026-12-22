<script setup lang="ts">
import type { Guide } from '../../core/geometry';
import type { Box } from '../../core/model';

defineProps<{
    guides: Guide[];
    gaps: Guide[];
    insertion?: { marker: Box; ghost: Box; label: string };
    marquee?: Box;
    group?: Box;
    items: Box[];
}>();

function bounds(currentBounds: Box): { left: string; top: string; width: string; height: string } {
    return {
        left: currentBounds.x + 'px',
        top: currentBounds.y + 'px',
        width: currentBounds.w + 'px',
        height: currentBounds.h + 'px',
    };
}

function line(guide: Guide): Record<string, string> {
    return guide.vertical
        ? { left: guide.at + 'px', top: guide.from + 'px', height: guide.to - guide.from + 'px' }
        : { left: guide.from + 'px', top: guide.at + 'px', width: guide.to - guide.from + 'px' };
}
</script>
<template>
  <div
    class="canvas-guides"
    aria-hidden="true"
  >
    <template v-if="insertion">
      <div
        class="flow-ghost"
        :style="bounds(insertion.ghost)"
      />
      <div
        class="flow-marker"
        :class="{ row: !insertion.marker.w }"
        :style="bounds(insertion.marker)"
      >
        <b class="destination">{{ insertion.label }}</b>
      </div>
    </template>
    <div
      v-if="marquee"
      class="marquee"
      :style="bounds(marquee)"
    />
    <div
      v-for="(b, i) in items"
      :key="i"
      class="member"
      :style="bounds(b)"
    />
    <div
      v-if="group"
      class="combined"
      :style="bounds(group)"
    />
    <div
      v-for="(g, i) in guides"
      :key="'snap' + i"
      class="guide"
      :class="{ vertical: g.vertical }"
      :style="line(g)"
    />
    <div
      v-for="(g, i) in gaps"
      :key="'gap' + i"
      class="guide distance"
      :class="{ vertical: g.vertical }"
      :style="line(g)"
    >
      <span>{{ Math.round((g.to - g.from) * 10) / 10 }}</span>
    </div>
  </div>
</template>
<style scoped>
.canvas-guides {
    pointer-events: none;
    --px: calc(1px / var(--z));
    --line: var(--guide);
}
.canvas-guides > div {
    position: absolute;
}
.flow-ghost {
    background: rgb(68 138 255 / 10%);
    outline: var(--px) dashed var(--blue);
}
.flow-marker {
    background: var(--blue);
    min-height: calc(3 * var(--px));
    min-width: calc(3 * var(--px));
    transform: translateY(-50%);
}
.destination {
    position: absolute;
    left: 50%;
    bottom: calc(100% + 9 * var(--px));
    transform: translateX(-50%) scale(calc(1 / var(--z)));
    transform-origin: center bottom;
    white-space: nowrap;
    background: var(--blue);
    padding: 3px 7px;
    color: var(--paper);
    font: 500 11px system-ui;
    border-radius: 4px;
}
.flow-marker.row {
    transform: translateX(-50%);
}
.flow-marker::before,
.flow-marker::after {
    content: '';
    position: absolute;
    top: 50%;
    left: 0;
    transform: translate(-50%, -50%);
    width: calc(7 * var(--px));
    height: calc(7 * var(--px));
    border-radius: 50%;
    background: var(--blue);
}
.flow-marker::after {
    left: 100%;
}
.flow-marker.row::before,
.flow-marker.row::after {
    top: 0;
    left: 50%;
}
.flow-marker.row::after {
    top: 100%;
}
.marquee,
.member,
.combined {
    outline: var(--px) solid var(--blue);
}
.marquee {
    background: rgb(68 138 255 / 13%);
}
.combined {
    outline-style: dashed;
}
.guide {
    height: var(--px);
    background: var(--line);
    transform: translateY(-50%);
}
.guide.vertical {
    width: var(--px);
    transform: translateX(-50%);
}
.guide::before,
.guide::after {
    content: '';
    position: absolute;
    width: var(--px);
    height: calc(7 * var(--px));
    top: 50%;
    transform: translate(-50%, -50%);
    background: var(--line);
}
.guide::after {
    left: 100%;
}
.vertical::before,
.vertical::after {
    height: var(--px);
    width: calc(7 * var(--px));
    left: 50%;
    top: 0;
}
.vertical::after {
    top: 100%;
}
.distance {
    --line: var(--guide-active);
}
.distance span {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%) scale(calc(1 / var(--z))) translateY(-14px);
    font:
        11px/16px ui-monospace,
        monospace;
    padding: 1px 5px;
    background: var(--guide-label);
    color: var(--paper);
    border-radius: 4px;
}
.distance.vertical span {
    transform: translate(-50%, -50%) scale(calc(1 / var(--z))) translateX(calc(50% + 6px));
}
</style>
