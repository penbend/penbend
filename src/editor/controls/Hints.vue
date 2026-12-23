<script setup lang="ts">
import { onUnmounted, provide, shallowRef } from 'vue';

import { hintKey } from './hints';
import Tooltip from './Tooltip.vue';

provide(hintKey, true);

// The browser shows its own tooltips late and never for the keyboard.
const shown = shallowRef<HTMLElement>();
let pointed: HTMLElement | undefined;
let quick = false;
let timer: ReturnType<typeof setTimeout> | undefined;

function show(element?: HTMLElement): void {
    clearTimeout(timer);
    shown.value = element;
}

function find(event: Event): HTMLElement | undefined {
    return (event.target as Element).closest<HTMLElement>('[data-tooltip]') ?? undefined;
}

function isCut(element: HTMLElement): boolean {
    return [element, ...element.querySelectorAll('.truncate')].some(
        (part) => part.scrollWidth > part.clientWidth,
    );
}

function wait(text: string): number {
    if (text) {
        return 800;
    }

    return quick ? 0 : 400;
}

// Only the first icon waits. The next icons show their name directly.
function point(event: PointerEvent): void {
    const element = find(event);

    if (event.pointerType === 'touch' || event.buttons || element === pointed) {
        return;
    }

    pointed = element;
    show();

    if (! element) {
        timer = setTimeout(() => (quick = false), 400);

        return;
    }

    const text = element.textContent.trim();

    const isRepeated = text.toLowerCase().includes(element.dataset.tooltip!.toLowerCase());

    if (isRepeated && ! isCut(element)) {
        return;
    }

    timer = setTimeout(() => {
        quick = true;
        show(element);
    }, wait(text));
}

function leave(): void {
    pointed = undefined;
    quick = false;
    show();
}

function focus(event: FocusEvent): void {
    const element = find(event);

    if (element === event.target && element?.matches('button:focus-visible')) {
        show(element);
    }
}

function press(event: KeyboardEvent): void {
    if (event.key === 'Escape' && shown.value && shown.value === document.activeElement) {
        event.stopPropagation();
    }

    show();
}

onUnmounted(() => clearTimeout(timer));
</script>
<template>
  <div
    @focusin="focus"
    @focusout="show()"
    @keydown="press"
    @pointerdown="show()"
    @pointerleave="leave"
    @pointerover="point"
    @wheel.passive="show()"
  >
    <slot />
    <Tooltip
      v-if="shown"
      :key="shown.dataset.tooltip"
      :anchor="shown"
      :side="shown.matches('.rail *, .item') ? 'right' : 'top'"
    >
      {{ shown.dataset.tooltip }}
    </Tooltip>
  </div>
</template>
