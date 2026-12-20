<script setup lang="ts">
import { ref } from 'vue';

import { useFieldDrag } from '../composables/useInspectorDrag';
import ControlGroup from './ControlGroup.vue';
import { InputControl } from './controls';

const p = withDefaults(
    defineProps<{
        label: string;
        short?: string;
        value: number;
        min?: number;
        max?: number;
        disabled?: boolean;
        slider?: boolean;
    }>(),
    { min: 0, max: 9999 },
);
const emit = defineEmits<{ preview: [value?: number]; edit: [value: number] }>();
const { drag, onLabelClick } = useFieldDrag();
const live = ref<number>();

function clamp(value: number): number {
    return Math.max(p.min, Math.min(p.max, Math.round(value)));
}

function cancel(event: KeyboardEvent): void {
    const input = event.target as HTMLInputElement;
    input.value = String(p.value);
    input.blur();
}

function change(event: Event): void {
    const input = event.target as HTMLInputElement;
    const numericValue = input.valueAsNumber;

    if (Number.isFinite(numericValue)) {
        emit('edit', clamp(numericValue));
    }

    input.value = String(Number.isFinite(numericValue) ? clamp(numericValue) : p.value);
}

function start(event: PointerEvent, slider = false): void {
    if (p.disabled || event.button !== 0) {
        return;
    }

    const initial = p.value;
    const track = (event.currentTarget as HTMLElement).getBoundingClientRect();

    function update(ev: PointerEvent): void {
        const value = slider
            ? p.min + ((p.max - p.min) * (ev.clientX - track.left)) / track.width
            : initial + (ev.clientX - event.clientX) * (ev.shiftKey ? 10 : 1);
        live.value = clamp(value);
        emit('preview', live.value);
    }

    if (slider) {
        update(event);
    }

    drag(event, update, (abort) => {
        const value = live.value;
        live.value = undefined;
        emit('preview');

        if (! abort && value !== undefined && value !== initial) {
            emit('edit', value);
        }
    });
}
</script>
<template>
  <ControlGroup
    :class="{ disabled }"
    :title="label"
    class="metric"
  >
    <span
      @click="onLabelClick"
      @pointerdown.left.prevent="start($event)"
    >{{ short ?? label }}</span>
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
