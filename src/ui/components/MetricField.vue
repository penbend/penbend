<script setup lang="ts">
import { ref } from 'vue';

import { useInspectorDrag } from '../composables/useInspectorDrag';
import ControlGroup from './ControlGroup.vue';
import { InputControl } from './controls';
const p = withDefaults(
    defineProps<{
        label: string
        short?: string
        value: number
        min?: number
        max?: number
        disabled?: boolean
        slider?: boolean
    }>(),
    { min: 0, max: 9999 },
);
const emit = defineEmits<{ preview: [value?: number]; edit: [value: number] }>();
const drag = useInspectorDrag();
const live = ref<number>();
const clamp = (value: number) => Math.max(p.min, Math.min(p.max, Math.round(value)));
function cancel(e: KeyboardEvent) {
    const input = e.target as HTMLInputElement;
    input.value = String(p.value);
    input.blur();
}
function change(e: Event) {
    const input = e.target as HTMLInputElement;
    const n = input.valueAsNumber;
    if (Number.isFinite(n)) emit('edit', clamp(n));
    input.value = String(Number.isFinite(n) ? clamp(n) : p.value);
}
function start(e: PointerEvent, slider = false) {
    if (p.disabled || e.button !== 0) return;
    const initial = p.value,
        track = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const update = (ev: PointerEvent) => {
        const value = slider
            ? p.min + ((p.max - p.min) * (ev.clientX - track.left)) / track.width
            : initial + (ev.clientX - e.clientX) * (ev.shiftKey ? 10 : 1);
        live.value = clamp(value);
        emit('preview', live.value);
    };
    if (slider) update(e);
    drag(e, update, (abort) => {
        const value = live.value;
        live.value = undefined;
        emit('preview');
        if (! abort && value !== undefined && value !== initial) emit('edit', value);
    });
}
</script>
<template>
  <ControlGroup
    :class="{ disabled }"
    :title="label"
    class="metric"
  >
    <span @pointerdown.prevent="start($event)">{{ short ?? label }}</span>
    <InputControl
      :aria-label="label"
      :disabled="disabled"
      :max="max"
      :min="min"
      :value="live ?? value"
      type="number"
      variant="bare"
      @change="change"
      @keydown.esc.stop="cancel"
    />
    <template v-if="slider">
      %
    </template>
  </ControlGroup>
  <InputControl
    v-if="slider"
    :aria-label="label + ' slider'"
    :max="max"
    :min="min"
    :value="live ?? value"
    class="opacity-range"
    type="range"
    variant="bare"
    @change="change"
    @pointerdown.prevent="start($event, true)"
  />
</template>
<style scoped>
.metric {
    min-width: 0;
}
.metric span {
    cursor: ew-resize;
    touch-action: none;
    white-space: nowrap;
    user-select: none;
}
.metric:not(.disabled) span:hover {
    color: var(--signal);
}
.disabled {
    opacity: 0.55;
}
.disabled span {
    cursor: default;
}
.opacity-range {
    width: 100%;
    accent-color: var(--signal);
    height: 14px;
    cursor: pointer;
    touch-action: none;
}
</style>
