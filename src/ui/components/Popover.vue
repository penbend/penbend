<script setup lang="ts">
import { onBeforeUnmount, useTemplateRef, watch } from 'vue';

const props = withDefaults(defineProps<{
    anchor?: HTMLElement | null
    placement?: 'side' | 'bottom-start' | 'bottom-end'
    gap?: number
    offset?: number
}>(), { gap: 8, offset: 0 });

const open = defineModel<boolean>({ required: true });
const panel = useTemplateRef('panel');
defineExpose({ panel });
let observer: ResizeObserver | undefined;

function position() {
    const el = panel.value;
    if (! el || ! props.anchor) return;
    const rect = props.anchor.getBoundingClientRect();
    const left = rect.left - el.offsetWidth - props.gap;
    const dropdown = props.placement === 'bottom-end' || props.placement === 'bottom-start';
    const x = dropdown
        ? props.placement === 'bottom-start' ? rect.left : rect.right - el.offsetWidth
        : left >= 8 ? left : rect.right + props.gap;
    let y = rect.top + props.offset;
    if (dropdown) {
        const below = rect.bottom + props.gap;
        const above = rect.top - props.gap - el.offsetHeight;
        y = below + el.offsetHeight > innerHeight - 8 && rect.top > innerHeight - rect.bottom
            ? above : below;
    }
    el.style.left = Math.max(8, Math.min(x, innerWidth - el.offsetWidth - 8)) + 'px';
    el.style.top = Math.max(8, Math.min(y, innerHeight - el.offsetHeight - 8)) + 'px';
}

function release() {
    observer?.disconnect();
    window.removeEventListener('resize', position);
    document.removeEventListener('scroll', position, true);
}

function toggle(event: Event) {
    open.value = (event as ToggleEvent).newState === 'open';
}

watch([open, panel, () => props.anchor], ([visible, el]) => {
    release();
    if (! el) return;
    if (! visible) {
        if (el.matches(':popover-open')) el.hidePopover();
        return;
    }
    if (! el.matches(':popover-open')) el.showPopover();
    position();
    observer = new ResizeObserver(position);
    observer.observe(el);
    window.addEventListener('resize', position);
    document.addEventListener('scroll', position, true);
}, { flush: 'post' });

onBeforeUnmount(release);
</script>
<template>
  <div
    ref="panel"
    data-ui="popover"
    popover="auto"
    role="dialog"
    @keydown.stop
    @toggle="toggle"
  >
    <slot />
  </div>
</template>
<style scoped>
[data-ui='popover'] {
    position: fixed;
    inset: auto;
    margin: 0;
    padding: 9px 12px 12px;
    border: 1px solid var(--divider, var(--color-line));
    border-radius: 11px;
    max-width: calc(100vw - 16px);
    max-height: calc(100dvh - 16px);
    background: var(--chrome, var(--color-surface));
    color: var(--ink-ui, var(--color-ink));
    box-shadow: 0 10px 38px #0003, 0 2px 6px #0002;
    overflow: auto;
    scrollbar-width: thin;
}
[data-ui='popover'][role='menu'] {
    padding: 5px;
}
</style>
