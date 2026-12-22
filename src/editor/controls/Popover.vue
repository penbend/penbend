<script setup lang="ts">
import { onBeforeUnmount, useTemplateRef, watch } from 'vue';

const props = withDefaults(
    defineProps<{
        anchor?: HTMLElement | null;
        placement?: 'side' | 'bottom-start' | 'bottom-end';
        gap?: number;
        offset?: number;
    }>(),
    { gap: 8, offset: 0 },
);

const open = defineModel<boolean>({ required: true });
const panel = useTemplateRef('panel');
defineExpose({ panel });
let observer: ResizeObserver | undefined;

function position(): void {
    const element = panel.value;

    if (! element || ! props.anchor) {
        return;
    }

    const bounds = props.anchor.getBoundingClientRect();
    const left = bounds.left - element.offsetWidth - props.gap;
    const dropdown = props.placement === 'bottom-end' || props.placement === 'bottom-start';
    let x;

    if (dropdown) {
        if (props.placement === 'bottom-start') {
            x = bounds.left;
        } else {
            x = bounds.right - element.offsetWidth;
        }
    } else if (left >= 8) {
        x = left;
    } else {
        x = bounds.right + props.gap;
    }

    let y = bounds.top + props.offset;

    if (dropdown) {
        const below = bounds.bottom + props.gap;
        const above = bounds.top - props.gap - element.offsetHeight;
        y =
            below + element.offsetHeight > innerHeight - 8 &&
            bounds.top > innerHeight - bounds.bottom
                ? above
                : below;
    }

    element.style.left = Math.max(8, Math.min(x, innerWidth - element.offsetWidth - 8)) + 'px';
    element.style.top = Math.max(8, Math.min(y, innerHeight - element.offsetHeight - 8)) + 'px';
}

function release(): void {
    observer?.disconnect();
    window.removeEventListener('resize', position);
    document.removeEventListener('scroll', position, true);
}

function toggle(event: Event): void {
    open.value = (event as ToggleEvent).newState === 'open';
}

watch(
    [open, panel, () => props.anchor],
    ([visible, element]) => {
        release();

        if (! element) {
            return;
        }

        if (! visible) {
            if (element.matches(':popover-open')) {
                element.hidePopover();
            }

            return;
        }

        if (! element.matches(':popover-open')) {
            element.showPopover();
        }

        position();
        observer = new ResizeObserver(position);
        observer.observe(element);
        window.addEventListener('resize', position);
        document.addEventListener('scroll', position, true);
    },
    { flush: 'post' },
);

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
    box-shadow: 0 10px 38px var(--shadow-raised), 0 2px 6px var(--shadow-panel);
    overflow: auto;
    scrollbar-width: thin;
}
[data-ui='popover'][role='menu'] {
    padding: 5px;
}
</style>
