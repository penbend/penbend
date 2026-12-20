<script setup lang="ts">
import { onMounted, onUnmounted, useTemplateRef } from 'vue';

const props = defineProps<{ anchor: HTMLElement, side?: 'right' | 'top' }>();
const tip = useTemplateRef('tip');
function place() {
    const el = tip.value;
    if (! el) return;
    const rect = props.anchor.getBoundingClientRect();
    const gap = 8;
    const { offsetWidth: width, offsetHeight: height } = el;
    const beside = props.side === 'right' && rect.right + width + 2 * gap <= innerWidth;
    const x = beside ? rect.right + gap : rect.left + (rect.width - width) / 2;
    const above = rect.top - height - gap;
    const y = beside ? rect.top + (rect.height - height) / 2 : above < gap ? rect.bottom + gap : above;
    el.style.left = Math.max(gap, Math.min(x, innerWidth - width - gap)) + 'px';
    el.style.top = Math.max(gap, Math.min(y, innerHeight - height - gap)) + 'px';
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
    border-radius: var(--tool-radius, 5px);
    color: var(--action-ink, #fff);
    background: var(--action, #27282a);
    box-shadow: 0 2px 6px #0002;
    pointer-events: none;
    font: 12px/1.4 system-ui;
}
</style>
