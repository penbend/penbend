<script setup lang="ts">
import { computed, ref } from 'vue';

import TokenButton from './_TokenButton.vue';
import ControlGroup from './ControlGroup.vue';
import DecimalInput from './DecimalInput.vue';
import { InputControl } from './inputs';
import { useFieldDrag } from './useInspectorDrag';

const p = withDefaults(
    defineProps<{
        label: string;
        short?: string;
        value: number;
        min?: number;
        max?: number;
        disabled?: boolean;
        mixed?: boolean;
        measured?: boolean;
        inherited?: boolean;
        expression?: string;
        unit?: string;
        stops?: number[];
        // A slider can stop before the largest value of the field.
        slider?: boolean | number;
        precision?: number;
        step?: number;
        pixelsPerStep?: number;
        empty?: boolean;
        placeholder?: string;
        changed?: boolean;
        variant?: 'field' | 'property';
        // The style of this field, if it can use a token.
        property?: string;
    }>(),
    { min: 0, max: 9999, precision: 0, step: 1, pixelsPerStep: 1 },
);
const emit = defineEmits<{ reset: []; preview: [value?: number]; edit: [value: number] }>();
const { drag, onLabelClick } = useFieldDrag();
const sliderMax = computed(() => (typeof p.slider === 'number' ? p.slider : p.max));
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
    input.value = p.mixed || p.empty ? '' : String(p.value);
    input.blur();
}

function change(event: Event): void {
    const input = event.target as HTMLInputElement;
    const numericValue = input.value ? Number(input.value) : NaN;

    if (! input.value) {
        emit('reset');
    }

    if (Number.isFinite(numericValue)) {
        emit('edit', clamp(numericValue));
        input.value = String(clamp(numericValue));
    } else {
        input.value = p.mixed || p.empty ? '' : String(p.value);
    }
}

function nudge(event: KeyboardEvent): void {
    if (! p.stops?.length || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) {
        return;
    }

    event.preventDefault();
    const input = event.target as HTMLInputElement;
    const value =
        input.value && Number.isFinite(Number(input.value)) ? Number(input.value) : p.value;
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
        const distance = Math.round((ev.clientX - event.clientX) / p.pixelsPerStep);

        if (! slider && distance === 0 && live.value === undefined) {
            return;
        }

        const delta = distance * p.step * (ev.shiftKey ? 10 : 1);
        const value = slider
            ? p.min + ((sliderMax.value - p.min) * (ev.clientX - track.left)) / track.width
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
    :class="{ disabled, changed: changed || live !== undefined, measured: (measured || expression) && live === undefined, 'prop grow': variant === 'property' }"
    :data-tooltip="expression ? label + ' · ' + expression : label"
    class="metric"
  >
    <span
      :class="{ truncate: variant === 'property' }"
      @click="onLabelClick"
      @pointerdown.left.prevent="start($event)"
    ><slot name="label">{{ short ?? label }}</slot></span>
    <small
      v-if="inherited"
      :data-tooltip="$t('inheritedRule')"
    >{{ $t('inheritedMarker') }}</small>
    <strong
      v-if="expression && live === undefined"
      class="truncate"
    >{{ expression }}</strong>
    <slot :live="live">
      <DecimalInput
        :aria-label="label"
        :disabled="disabled"
        :max="max"
        :min="min"
        :placeholder="mixed ? $t('mixed') : placeholder"
        :step="step"
        :value="live ?? typing ?? (mixed || empty ? '' : value)"
        variant="bare"
        @blur="typing = undefined"
        @change="change"
        @input="typing = ($event.target as HTMLInputElement).value"
        @keydown="nudge"
        @keydown.enter="($event.target as HTMLInputElement).blur()"
        @keydown.esc.stop="cancel"
      />
    </slot>
    <small v-if="unit">{{ unit }}</small>
    <TokenButton
      v-if="property"
      :label="label"
      :property="property"
      class="tokens"
    />
  </component>
  <InputControl
    v-if="slider"
    :aria-label="label + ' slider'"
    :max="sliderMax"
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
/* The button is there for a pointer, for the keyboard and for a field with a token. */
.metric {
    position: relative;
}
.tokens {
    position: absolute;
    right: 2px;
    border-radius: 5px;
    background: var(--chrome);
    opacity: 0;
}
.metric:hover .tokens,
.metric:focus-within .tokens,
.tokens.linked {
    opacity: 1;
}
.metric.changed {
    color: var(--signal);
}
.metric strong {
    color: var(--ink-ui, currentColor);
    font-weight: normal;
    flex-shrink: 0;
    max-width: 48%;
}
.metric:focus-within strong {
    display: none;
}
.metric.measured:not(:focus-within) :deep(input) {
    color: var(--subtle-ui);
    text-align: right;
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
