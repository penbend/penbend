<script setup lang="ts">
import { Copy } from '@lucide/vue';
import { computed, ref, watch } from 'vue';

import {
    fromChannels,
    fromHsl,
    fromHsv,
    fromOklch,
    hexColor,
    toChannels,
    toHsl,
    toHsv,
    toOklch,
    type Triple,
} from '../../core/color';
import ControlGroup from './ControlGroup.vue';
import DecimalInput from './DecimalInput.vue';
import { InputControl } from './inputs';
import ToolButton from './ToolButton.vue';
import { useInspectorDrag } from './useInspectorDrag';

const props = defineProps<{ label: string; color: string }>();
const emit = defineEmits<{ edit: [value: string]; preview: [value?: string] }>();

interface Space {
    name: string;
    parts: [string, string, string];
    // The largest value of each field, and the value that stands for 1.
    max: Triple;
    scale: Triple;
    digits: Triple;
    read: (rgb: Triple) => Triple;
    write: (values: Triple) => Triple;
}

const spaces: Space[] = [
    {
        name: 'oklch',
        parts: ['L', 'C', 'H'],
        max: [100, 0.4, 360],
        scale: [100, 1, 1],
        digits: [1, 3, 1],
        read: toOklch,
        write: fromOklch,
    },
    {
        name: 'hsl',
        parts: ['H', 'S', 'L'],
        max: [360, 100, 100],
        scale: [1, 100, 100],
        digits: [0, 1, 1],
        read: toHsl,
        write: fromHsl,
    },
    {
        name: 'rgb',
        parts: ['R', 'G', 'B'],
        max: [255, 255, 255],
        scale: [255, 255, 255],
        digits: [0, 0, 0],
        read: (rgb) => rgb,
        write: (rgb) => rgb,
    },
];
const previous = props.color;
const drag = useInspectorDrag();

function parts(color: string): { hsv: Triple; alpha: number } {
    const [red, green, blue, alpha] = toChannels(color);

    return { hsv: toHsv([red, green, blue]), alpha };
}

const chosen = ref(parts(props.color));
const rgb = computed(() => fromHsv(chosen.value.hsv));
const solid = computed(() => fromChannels([...rgb.value, 1]));
const current = computed(() => fromChannels([...rgb.value, chosen.value.alpha]));

// A gray has no hue, so keep the place of the hue while the color stays the same.
watch(
    () => props.color,
    (color) => {
        if (color !== current.value) {
            chosen.value = parts(color);
        }
    },
);

function clamp(value: number): number {
    return Math.max(0, Math.min(1, value));
}

function start(event: PointerEvent, area: 'field' | 'hue' | 'alpha'): void {
    const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const before = chosen.value;

    function move({ clientX, clientY }: PointerEvent): void {
        const x = clamp((clientX - bounds.left) / bounds.width);
        const y = clamp((clientY - bounds.top) / bounds.height);
        const [hue, saturation, value] = chosen.value.hsv;

        if (area === 'field') {
            chosen.value = { ...chosen.value, hsv: [hue, x, 1 - y] };
        } else if (area === 'hue') {
            chosen.value = { ...chosen.value, hsv: [y * 360, saturation, value] };
        } else {
            chosen.value = { ...chosen.value, alpha: 1 - y };
        }

        emit('preview', current.value);
    }

    move(event);
    drag(event, move, (abort) => {
        const value = current.value;
        emit('preview');

        if (abort) {
            chosen.value = before;
        } else {
            emit('edit', value);
        }
    });
}

function shown(space: Space): Triple {
    return space
        .read(rgb.value)
        .map((value, index) =>
            Number((value * space.scale[index]).toFixed(space.digits[index])),
        ) as Triple;
}

function change(space: Space, index: number, event: Event): void {
    const text = (event.target as HTMLInputElement).value;

    if (! text) {
        return;
    }

    const values = shown(space);
    values[index] = Math.max(0, Math.min(space.max[index], Number(text)));
    const color = space.write(values.map((value, at) => value / space.scale[at]) as Triple);
    emit('edit', fromChannels([...color, chosen.value.alpha]));
}

function changeHex(event: Event): void {
    const input = event.target as HTMLInputElement;
    const color = hexColor(input.value);

    if (color) {
        emit('edit', color);
    } else {
        input.value = current.value;
    }
}

function copy(space?: Space): void {
    const [first, second, third] = space ? shown(space) : [];
    const percent = space && space.max.map((max) => (max === 100 ? '%' : ''));
    const css = space
        ? space.name +
          '(' +
          [first, second, third].map((value, at) => value + percent![at]).join(' ') +
          ')'
        : current.value;
    void navigator.clipboard.writeText(css);
}
</script>

<template>
  <div class="picker">
    <div
      :style="{ backgroundColor: 'hsl(' + chosen.hsv[0] + ' 100% 50%)' }"
      class="spectrum"
      @pointerdown.left.prevent="start($event, 'field')"
    >
      <i :style="{ left: chosen.hsv[1] * 100 + '%', top: (1 - chosen.hsv[2]) * 100 + '%', background: solid }" />
    </div>
    <div
      :style="{ '--solid': solid }"
      class="strip alpha"
      @pointerdown.left.prevent="start($event, 'alpha')"
    >
      <i :style="{ top: (1 - chosen.alpha) * 100 + '%' }" />
    </div>
    <div
      class="strip hue"
      @pointerdown.left.prevent="start($event, 'hue')"
    >
      <i :style="{ top: chosen.hsv[0] / 3.6 + '%' }" />
    </div>
    <div class="values">
      <div class="compare">
        <i :style="{ background: previous }" /><i :style="{ background: current }" />
        <small>{{ $t('previousColor') }}</small><small>{{ $t('newColor') }}</small>
      </div>
      <div
        v-for="space in spaces"
        :key="space.name"
        class="row"
      >
        <div class="channels">
          <label
            v-for="(part, index) in space.parts"
            :key="part"
          >
            <DecimalInput
              :aria-label="label + ' ' + space.name + ' ' + part"
              :max="space.max[index]"
              :min="0"
              :step="space.max[index] < 1 ? 0.01 : 1"
              :value="shown(space)[index]"
              variant="bare"
              @change="change(space, index, $event)"
              @keydown.enter="($event.target as HTMLInputElement).blur()"
            /><small>{{ part }}</small>
          </label>
        </div>
        <ToolButton
          :tooltip="$t('copyName', { name: space.name })"
          variant="icon"
          @click="copy(space)"
        >
          <Copy />
        </ToolButton>
      </div>
      <div class="row">
        <ControlGroup class="grow">
          <InputControl
            :aria-label="label + ' hex'"
            :value="current"
            spellcheck="false"
            variant="bare"
            @change="changeHex"
            @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
          />
        </ControlGroup>
        <ToolButton
          :tooltip="$t('copyName', { name: 'hex' })"
          variant="icon"
          @click="copy()"
        >
          <Copy />
        </ToolButton>
      </div>
    </div>
  </div>
</template>

<style scoped>
.picker {
    display: grid;
    grid-template-columns: 216px 14px 14px 196px;
    gap: 10px;
}
.spectrum,
.strip {
    position: relative;
    touch-action: none;
    cursor: crosshair;
    border-radius: 5px;
}
.spectrum {
    min-height: 216px;
    background-image:
        linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent);
}
.alpha {
    background:
        linear-gradient(to bottom, var(--solid), transparent),
        repeating-conic-gradient(#8884 0 25%, transparent 0 50%) 0/8px 8px;
}
.hue {
    background: linear-gradient(to bottom, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
}
.picker :is(.spectrum, .strip) i {
    position: absolute;
    width: 14px;
    height: 14px;
    border: 2px solid white;
    border-radius: 50%;
    box-shadow:
        0 1px 3px #0008,
        inset 0 0 1px #0008;
    transform: translate(-50%, -50%);
    pointer-events: none;
}
.picker .strip i {
    left: 50%;
    height: 7px;
    width: 18px;
    border-radius: 3px;
}
.values {
    display: grid;
    gap: 7px;
    align-content: space-between;
}
.compare {
    display: grid;
    grid-template-columns: 1fr 1fr;
    text-align: center;
    row-gap: 3px;
}
.compare i {
    height: 34px;
    box-shadow: inset 0 0 0 1px var(--swatch-edge);
}
.compare i:first-child {
    border-radius: 5px 0 0 5px;
}
.compare i:nth-child(2) {
    border-radius: 0 5px 5px 0;
}
.values small {
    color: var(--subtle-ui);
    font-size: 10.5px;
    text-align: center;
}
.channels {
    flex: 1;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 1px;
}
.channels label {
    display: grid;
    gap: 2px;
}
.values :deep(input) {
    text-align: center;
    width: 100%;
    font-variant-numeric: tabular-nums;
}
.channels :deep(input) {
    height: 25px;
    padding: 0 2px;
    background: var(--surface);
}
.channels label:first-child :deep(input) {
    border-radius: 5px 0 0 5px;
}
.channels label:last-child :deep(input) {
    border-radius: 0 5px 5px 0;
}
.channels :deep(input:focus) {
    outline: 1.5px solid var(--accent);
}
.values .row {
    align-items: start;
    gap: 6px;
}
@media (max-width: 560px) {
    .picker {
        grid-template-columns: minmax(0, 1fr) 14px 14px;
    }
    .values {
        grid-column: 1 / -1;
    }
}
</style>
