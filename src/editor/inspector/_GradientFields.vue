<script setup lang="ts">
import { Minus, Plus, RotateCw } from '@lucide/vue';
import { computed, ref, useTemplateRef } from 'vue';

import {
    colorAt,
    type Gradient,
    gradients,
    type GradientStop,
    writeGradient,
} from '../../core/paint';
import {
    ColorField,
    hexColor,
    MetricField,
    SelectControl,
    ToolButton,
    useInspectorDrag,
} from '../controls';

const props = defineProps<{
    gradient: Gradient;
    tokens: Record<string, string>;
    palette?: string[];
    project?: boolean;
}>();
const emit = defineEmits<{
    edit: [value: Gradient];
    preview: [value?: Gradient];
    create: [name: string, value: string, gradient: Gradient];
}>();

const drag = useInspectorDrag();
const bar = useTemplateRef('bar');
const moving = ref<Gradient>();
const shown = computed(() => moving.value ?? props.gradient);
const track = computed(() =>
    writeGradient({
        kind: 'linear',
        angle: 90,
        details: shown.value.details?.match(/in [\w -]+$/)?.[0],
        stops: shown.value.stops,
    }),
);
// The place between two stops where their colors have equal parts.
const middles = computed(() =>
    shown.value.stops.slice(0, -1).map((stop, index) => {
        return stop.middle ?? (stop.at + shown.value.stops[index + 1].at) / 2;
    }),
);

function resolve(color: string): string {
    return (
        hexColor(props.tokens[/^var\((--[\w-]+)\)$/.exec(color)?.[1] ?? ''] ?? color) ?? '#000000'
    );
}

function place(event: MouseEvent): number {
    const { left, width } = bar.value!.getBoundingClientRect();

    return Math.round(Math.max(0, Math.min(1, (event.clientX - left) / width)) * 100);
}

function withStop(index: number, changes: Partial<GradientStop>): Gradient {
    const { stops } = props.gradient;

    return {
        ...props.gradient,
        stops: stops.map((stop, at) => (at === index ? { ...stop, ...changes } : stop)),
    };
}

// A stop stays between its neighbors, so the rows below keep their order.
function moved(index: number, key: 'at' | 'middle', value: number): Gradient {
    const { stops } = props.gradient;
    const low = key === 'at' ? (stops[index - 1]?.at ?? 0) : stops[index].at;
    const high = stops[index + 1]?.at ?? 100;
    const at = Math.max(low, Math.min(high, value));

    return withStop(index, key === 'at' ? { at, middle: undefined } : { middle: at });
}

function start(event: PointerEvent, index: number, key: 'at' | 'middle'): void {
    drag(
        event,
        (move) => {
            moving.value = moved(index, key, place(move));
            emit('preview', moving.value);
        },
        (abort) => {
            const next = moving.value;
            moving.value = undefined;
            emit('preview');

            if (! abort && next) {
                emit('edit', next);
            }
        },
    );
}

function nudge(event: KeyboardEvent, index: number, key: 'at' | 'middle'): void {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];

    if (step) {
        event.preventDefault();
        const from = key === 'at' ? props.gradient.stops[index].at : middles.value[index];
        emit('edit', moved(index, key, Math.round(from) + step * (event.shiftKey ? 10 : 1)));
    } else if (key === 'at' && ['Delete', 'Backspace'].includes(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        remove(index);
    }
}

function add(at: number): void {
    const { stops } = props.gradient;
    const next = [...stops, { color: colorAt(stops, at, resolve), at }];
    emit('edit', { ...props.gradient, stops: next.sort((first, second) => first.at - second.at) });
}

// Put a new stop in the largest space.
function addBetween(): void {
    const { stops } = props.gradient;
    const spaces = stops.slice(1).map((stop, index) => stop.at - stops[index].at);
    const index = spaces.indexOf(Math.max(...spaces));
    add(Math.round((stops[index].at + stops[index + 1].at) / 2));
}

function remove(index: number): void {
    const { stops } = props.gradient;

    if (stops.length > 2) {
        emit('edit', { ...props.gradient, stops: stops.filter((_, at) => at !== index) });
    }
}
</script>

<template>
  <div
    class="gradient"
    :style="tokens"
  >
    <div
      ref="bar"
      class="bar"
      :style="{ '--stops': track }"
      :data-tooltip="$t('addStop')"
      @click="add(place($event))"
    />
    <ToolButton
      v-for="(at, index) in middles"
      :key="'middle' + index"
      class="middle"
      role="slider"
      :aria-label="$t('middleOf', { first: index + 1, second: index + 2 })"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="at"
      :style="{ left: at + '%' }"
      @pointerdown.left.prevent="start($event, index, 'middle')"
      @keydown="nudge($event, index, 'middle')"
    />
    <ToolButton
      v-for="(stop, index) in shown.stops"
      :key="'stop' + index"
      class="stop"
      role="slider"
      :aria-label="$t('stopNumber', { number: index + 1 })"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="stop.at"
      :style="{ left: stop.at + '%', '--color': stop.color }"
      @pointerdown.left.prevent="start($event, index, 'at')"
      @keydown="nudge($event, index, 'at')"
    />
  </div>
  <div class="row">
    <SelectControl
      class="grow"
      :aria-label="$t('gradientType')"
      :value="gradient.kind"
      @change="emit('edit', { ...gradient, kind: ($event.target as HTMLSelectElement).value as Gradient['kind'], details: undefined })"
    >
      <option
        v-for="name in gradients"
        :key="name"
        :value="name"
      >
        {{ $t('gradientNames.' + name) }}
      </option>
    </SelectControl>
    <MetricField
      v-if="gradient.kind !== 'radial'"
      class="angle"
      :label="$t('angle')"
      :min="-360"
      :max="360"
      unit="°"
      :value="gradient.angle"
      @edit="emit('edit', { ...gradient, angle: $event })"
      @preview="emit('preview', $event === undefined ? undefined : { ...gradient, angle: $event })"
    >
      <template #label>
        <RotateCw @click.prevent="emit('edit', { ...gradient, angle: (gradient.angle + 45) % 360 })" />
      </template>
    </MetricField>
    <ToolButton
      variant="icon"
      :tooltip="$t('addStop')"
      @click="addBetween"
    >
      <Plus />
    </ToolButton>
  </div>
  <ColorField
    v-for="(stop, index) in gradient.stops"
    :key="index"
    :label="$t('stopNumber', { number: index + 1 })"
    :project="project"
    :value="stop.color"
    :tokens="tokens"
    :palette="palette"
    @edit="emit('edit', withStop(index, { color: $event }))"
    @preview="emit('preview', $event === undefined ? undefined : withStop(index, { color: $event }))"
    @create="(name, value) => emit('create', name, value, withStop(index, { color: 'var(--' + name + ')' }))"
  >
    <ToolButton
      variant="icon"
      :disabled="gradient.stops.length < 3"
      :tooltip="$t('removeStop', { number: index + 1 })"
      @click="remove(index)"
    >
      <Minus />
    </ToolButton>
  </ColorField>
</template>

<style scoped>
.gradient {
    position: relative;
    margin: 10px 0 14px;
}
.bar {
    height: 20px;
    border-radius: 5px;
    background:
        var(--stops),
        repeating-conic-gradient(#8884 0 25%, transparent 0 50%) 0 / 8px 8px;
    box-shadow: inset 0 0 0 1px var(--swatch-edge);
    cursor: copy;
}
.gradient button {
    position: absolute;
    min-width: 0;
    min-height: 0;
    padding: 0;
    touch-action: none;
    cursor: ew-resize;
}
.gradient .stop,
.gradient .stop:hover {
    top: 14px;
    width: 14px;
    height: 14px;
    margin-left: -7px;
    border-radius: 4px;
    border: 2px solid white;
    background: linear-gradient(var(--color), var(--color)), white;
    box-shadow:
        0 0 0 1px var(--swatch-edge),
        0 1px 3px #0006;
}
.gradient .middle {
    top: -9px;
    width: 8px;
    height: 8px;
    margin-left: -4px;
    rotate: 45deg;
    border-radius: 1.5px;
    background: var(--subtle-ui);
}
.gradient .middle:hover {
    background: var(--ink-ui);
}
.angle {
    flex: 0 0 82px;
}
.angle svg {
    cursor: pointer;
}
</style>
