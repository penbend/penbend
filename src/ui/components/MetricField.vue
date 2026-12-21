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
        mixed?: boolean;
        stops?: number[];
        slider?: boolean;
        precision?: number;
        variant?: 'field' | 'property';
    }>(),
    { min: 0, max: 9999, precision: 0 },
);
const emit = defineEmits<{ reset: []; preview: [value?: number]; edit: [value: number] }>();
const { drag, onLabelClick } = useFieldDrag();
const live = ref<number>();
// A remeasurement in the iframe may arrive between a keystroke and blur.
const typing = ref<string>();

function clamp(value: number): number {
    const rounded = p.precision ? Number(value.toFixed(p.precision)) : Math.round(value);

    return Math.max(p.min, Math.min(p.max, rounded));
}

function cancel(event: KeyboardEvent): void {
    const input = event.target as HTMLInputElement;
    typing.value = undefined;
    input.value = p.mixed ? '' : String(p.value);
    input.blur();
}

function change(event: Event): void {
    const input = event.target as HTMLInputElement;
    const numericValue = input.valueAsNumber;

    if (! input.value && ! input.validity.badInput) {
        emit('reset');
    }

    if (Number.isFinite(numericValue)) {
        emit('edit', clamp(numericValue));
    }

    input.value = String(Number.isFinite(numericValue) ? clamp(numericValue) : p.value);
}

function nudge(event: KeyboardEvent): void {
    if (! p.stops?.length || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) {
        return;
    }

    event.preventDefault();
    const input = event.target as HTMLInputElement;
    const value = Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : p.value;
    const next =
        event.key === 'ArrowUp'
            ? p.stops.find((stop) => stop > value)
            : p.stops.findLast((stop) => stop < value);

    if (next !== undefined) {
        typing.value = String(next);
        input.value = String(next);
        emit('edit', next);
    }
}

function start(event: PointerEvent, slider = false): void {
    if (p.disabled || event.button !== 0) {
        return;
    }

    const initial = p.value;
    const track = (event.currentTarget as HTMLElement).getBoundingClientRect();

    function update(ev: PointerEvent): void {
        const distance = Math.round(ev.clientX - event.clientX);

        if (! slider && distance === 0 && live.value === undefined) {
            return;
        }

        const delta = distance * (ev.shiftKey ? 10 : 1);
        const value = slider
            ? p.min + ((p.max - p.min) * (ev.clientX - track.left)) / track.width
            : initial + delta;

        // A numeric prop can be signed or fractional and has no pixel limits.
        live.value = p.variant === 'property' ? value : clamp(value);

        if (p.stops?.length) {
            live.value = p.stops.reduce((nearest, stop) =>
                Math.abs(stop - value) < Math.abs(nearest - value) ? stop : nearest,
            );
        }

        emit('preview', live.value);
    }

    if (slider) {
        update(event);
    }

    drag(event, update, (abort) => {
        const value = live.value;
        live.value = undefined;
        emit('preview');

        if (! abort && value !== undefined && (value !== initial || p.mixed)) {
            emit('edit', value);
        }
    });
}
</script>
<template>
  <component
    :is="variant === 'property' ? 'label' : ControlGroup"
    :class="{ disabled, 'prop grow': variant === 'property' }"
    :title="label"
    class="metric"
  >
    <span
      :class="{ truncate: variant === 'property' }"
      @click="onLabelClick"
      @pointerdown.left.prevent="start($event)"
    >{{ short ?? label }}</span>
    <slot :live="live">
      <InputControl
        :aria-label="label"
        :disabled="disabled"
        :max="max"
        :min="min"
        :placeholder="mixed ? 'Mixed' : undefined"
        :value="live ?? typing ?? (mixed ? '' : value)"
        type="number"
        variant="bare"
        @blur="typing = undefined"
        @change="change"
        @input="typing = ($event.target as HTMLInputElement).value"
        @keydown="nudge"
        @keydown.enter="($event.target as HTMLInputElement).blur()"
        @keydown.esc.stop="cancel"
      />
    </slot>
    <template v-if="slider">
      %
    </template>
  </component>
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
