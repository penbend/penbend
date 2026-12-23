<script setup lang="ts">
import { onMounted, onUnmounted, useTemplateRef } from 'vue';

const props = defineProps<{ anchor: HTMLElement; side?: 'right' | 'top' }>();
const tip = useTemplateRef('tip');

function place(): void {
    const element = tip.value;

    if (! element) {
        return;
    }

    const bounds = props.anchor.getBoundingClientRect();
    const gap = 8;
    const { offsetWidth: width, offsetHeight: height } = element;
    // Next to the whole panel, so the other buttons in a row stay visible.
    const { right } = (
        props.anchor.closest('aside, .rail') ?? props.anchor
    ).getBoundingClientRect();
    const beside = props.side === 'right' && right + width + 2 * gap <= innerWidth;
    const x = beside ? right + gap : bounds.left + (bounds.width - width) / 2;
    const above = bounds.top - height - gap;
    let y;

    if (beside) {
        y = bounds.top + (bounds.height - height) / 2;
    } else if (above < gap) {
        y = bounds.bottom + gap;
    } else {
        y = above;
    }

    element.style.left = Math.max(gap, Math.min(x, innerWidth - width - gap)) + 'px';
    element.style.top = Math.max(gap, Math.min(y, innerHeight - height - gap)) + 'px';
}

onMounted(() => {
    tip.value?.showPopover();
    place();
    window.addEventListener('resize', place);
});
onUnmounted(() => window.removeEventListener('resize', place));
</script>
<template>
  <span
    ref="tip"
    data-ui="tooltip"
    popover="manual"
    role="tooltip"
  ><slot /></span>
</template>
<style scoped>
[data-ui='tooltip'] {
    position: fixed;
    inset: auto;
    margin: 0;
    padding: 5px 8px;
    max-width: min(250px, 90vw);
    white-space: normal;
    overflow-wrap: anywhere;
    border-radius: var(--tool-radius, 5px);
    color: var(--action-ink);
    background: var(--action, var(--color-canvas));
    box-shadow: 0 2px 6px var(--shadow-panel);
    pointer-events: none;
    font: 12px/1.4 system-ui;
}
</style>
