<script setup lang="ts">
import { Link2, Radius, RotateCcw, Unlink } from '@lucide/vue';
import { computed, ref } from 'vue';

import { type ElementStyle, validStyle } from '../../core/elementStyle';
import { MetricField, SelectControl, ToolButton } from '../controls';
import { vOptionPreview } from '../review/optionPreview';
import SpacingFields from './_SpacingFields.vue';
import { type DesignValues, metricLabel } from './designValues';

import type { PropValue } from '../../core/model';

const p = defineProps<{
    values: Record<string, PropValue>;
    styleValues: ElementStyle;
    stops: (property: string) => number[];
    conflict?: string;
    design?: DesignValues;
}>();

type Changes = Record<string, string | undefined>;

const emit = defineEmits<{ edit: [changes: Changes]; preview: [changes?: Changes] }>();
const sizes = ['width', 'height'] as const;
const names = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];
const ratio = ref<number>();
const split = ref(false);

function display(key: keyof ElementStyle): string {
    return String(p.values[key] ?? p.styleValues[key] ?? '');
}

function pixels(key: keyof ElementStyle): number {
    const value = display(key);

    return parseFloat(value.endsWith('px') ? value : (p.styleValues[key] ?? '')) || 0;
}

type Axis = (typeof sizes)[number];

function sizing(key: Axis): string {
    if (! p.design) {
        return String(p.values[key] ?? '');
    }

    return p.design.source[key] ?? '';
}

function measurement(key: Axis): number {
    const value = Number.parseFloat(p.styleValues[key] ?? '');

    return Number.isFinite(value) ? Number(value.toFixed(2)) : pixels(key);
}

function fixed(key: Axis): boolean {
    const value = sizing(key);

    return /^\d+(?:\.\d+)?px$/.test(value) && parseFloat(value) === measurement(key);
}

function size(key: Axis, value?: number): Changes | undefined {
    if (value === undefined) {
        return;
    }

    const patch: Changes = { [key]: value + 'px' };

    if (ratio.value) {
        const other = key === 'width' ? 'height' : 'width';
        const linked = key === 'width' ? value / ratio.value : value * ratio.value;
        patch[other] = Math.max(1, Math.min(9999, Math.round(linked))) + 'px';
    }

    return patch;
}

function mode(key: Axis, event: Event): void {
    ratio.value = undefined;
    const value = (event.target as HTMLSelectElement).value;
    emit('edit', { [key]: value || undefined });
}

const showGap = computed(
    () =>
        /flex|grid/.test(p.styleValues.display ?? '') ||
        ['gap', 'row-gap', 'column-gap'].some((key) => key in p.values),
);
const gaps = computed(() => {
    const row = p.design?.source['row-gap'];
    const column = p.design?.source['column-gap'];
    const [first, second = first] = display('gap').split(' ');
    const splitGap =
        first !== second || row !== column || 'row-gap' in p.values || 'column-gap' in p.values;

    if (p.design && splitGap) {
        return [
            { key: 'row-gap', label: 'rowGap', value: first, expression: metricLabel(row) },
            {
                key: 'column-gap',
                label: 'columnGap',
                value: second,
                expression: metricLabel(column),
            },
        ];
    }

    return [{ key: 'gap', label: 'gap', value: first, expression: metricLabel(row) }];
});

function resetGap(): void {
    const keys = gaps.value.map((gap) => gap.key);
    emit('edit', Object.fromEntries(keys.map((key) => [key, undefined])));
}

const radius = computed(() => display('border-radius'));
const quad = computed(() => {
    const parts = radius.value.split(/\s+/);

    if (! validStyle('border-radius', radius.value)) {
        return;
    }

    const [top, right = top, bottom = top, left = right] = parts.map((part) => parseFloat(part));

    return [top, right, bottom, left];
});
const independent = computed(() => quad.value && (split.value || radius.value.includes(' ')));

function corner(currentIndex: number, currentRadius?: number): Changes | undefined {
    if (currentRadius === undefined) {
        return;
    }

    const parts = quad.value!.map(
        (value, index) => (index === currentIndex ? currentRadius : value) + 'px',
    );

    return { 'border-radius': parts.join(' ') };
}

function toggleCorners(): void {
    if (independent.value) {
        split.value = false;
        emit('edit', { 'border-radius': quad.value![0] + 'px' });
    } else {
        split.value = true;
    }
}
</script>
<template>
  <div class="inline-metrics">
    <div class="row heading">
      <h4 class="grow">
        {{ $t('size') }}
      </h4>
      <ToolButton
        variant="icon"
        :tooltip="ratio ? $t('unlinkDimensions') : $t('linkDimensions')"
        :aria-pressed="!!ratio"
        @click="
          ratio = ratio
            ? undefined
            : Math.max(1, pixels('width')) / Math.max(1, pixels('height'))
        "
      >
        <Link2 v-if="ratio" /><Unlink v-if="! (ratio)" />
      </ToolButton>
    </div>
    <div
      v-for="k of sizes"
      :key="k"
      class="size-row"
      :class="{ dimension: design }"
    >
      <MetricField
        :label="k === 'width' ? 'Width' : 'Height'"
        :short="k === 'width' ? 'W' : 'H'"
        :value="design ? measurement(k) : Math.round(pixels(k) * 100) / 100"
        :measured="!!design && !fixed(k)"
        :inherited="design?.inherited.has(k)"
        :unit="design ? 'px' : undefined"
        :min="1"
        :precision="2"
        :stops="stops(k)"
        @reset="emit('edit', { [k]: undefined })"
        @preview="emit('preview', size(k, $event))"
        @edit="emit('edit', size(k, $event)!)"
      />
      <SelectControl
        v-option-preview="
          (v) => emit('preview', v === undefined ? undefined : { [k]: v || undefined })
        "
        :aria-label="$t('cssName', { name: k })"
        :value="sizing(k)"
        :title="sizing(k)"
        :class="{ unknown: design && !sizing(k) }"
        @change="mode(k, $event)"
      >
        <option
          v-if="!design"
          value=""
        >
          {{ k in values ? $t('reset') : $t('fromCSS') }}
        </option>
        <option
          v-if="design && !sizing(k)"
          value=""
          disabled
        >
          {{ $t('actualValue') }}
        </option>
        <option
          v-if="sizing(k) && !['auto', '100%', 'fit-content'].includes(sizing(k))"
          :value="sizing(k)"
          disabled
        >
          {{ fixed(k) ? $t('fixed') : metricLabel(sizing(k)) ?? sizing(k) }}
        </option>
        <option
          v-if="design && !fixed(k) && measurement(k) > 0 && measurement(k) < 10000"
          :value="measurement(k) + 'px'"
        >
          {{ $t('fixed') }}
        </option>
        <option value="auto">
          {{ $t('auto') }}
        </option>
        <option value="fit-content">
          {{ $t('hug') }}
        </option>
        <option value="100%">
          {{ $t('fill') }}
        </option>
      </SelectControl>
      <ToolButton
        v-if="k in values"
        variant="icon"
        :tooltip="$t('resetName', { name: k })"
        @click="emit('edit', { [k]: undefined })"
      >
        <RotateCcw />
      </ToolButton>
    </div>
    <slot v-if="conflict === 'width' || conflict === 'height'" />
    <slot name="limits" />
    <div class="row heading">
      <h4 class="grow">
        {{ $t('spacing') }}
      </h4>
    </div>
    <div
      v-if="showGap"
      class="row"
    >
      <MetricField
        v-for="gap in gaps"
        :key="gap.key"
        :label="$t(gap.label)"
        :value="parseFloat(gap.value) || 0"
        :expression="gap.expression"
        :inherited="design?.inherited.has('gap')"
        :precision="2"
        :stops="gap.key === 'gap' ? stops('gap') : undefined"
        @reset="emit('edit', { [gap.key]: undefined })"
        @edit="emit('edit', { [gap.key]: $event + 'px' })"
        @preview="emit('preview', $event === undefined ? undefined : { [gap.key]: $event + 'px' })"
      />
      <ToolButton
        v-if="gaps.some((gap) => gap.key in values)"
        variant="icon"
        :tooltip="$t('resetGap')"
        @click="resetGap"
      >
        <RotateCcw />
      </ToolButton>
    </div>
    <slot v-if="gaps.some((gap) => gap.key === conflict)" />
    <template
      v-for="group in (['margin', 'padding'] as const)"
      :key="group"
    >
      <SpacingFields
        :design="design"
        :kind="group"
        :stops="stops"
        :values="values"
        :style-values="styleValues"
        @preview="emit('preview', $event)"
        @edit="emit('edit', $event)"
      />
      <slot v-if="conflict?.startsWith(group)" />
    </template>
    <div class="row heading">
      <h4 class="grow">
        {{ $t('appearance') }}
      </h4>
    </div>
    <div class="row">
      <MetricField
        v-if="!independent"
        :label="$t('cornerRadius')"
        short="Radius"
        :value="pixels('border-radius')"
        :precision="2"
        @reset="emit('edit', { 'border-radius': undefined })"
        @preview="
          emit(
            'preview',
            $event === undefined ? undefined : { 'border-radius': $event + 'px' },
          )
        "
        @edit="emit('edit', { 'border-radius': $event + 'px' })"
      />
      <span
        v-if="! (!independent)"
        class="muted grow"
      >{{ $t('radius') }}</span>
      <ToolButton
        v-if="quad"
        variant="icon"
        :tooltip="independent ? $t('linkCorners') : $t('independentCorners')"
        :aria-pressed="!!independent"
        @click="toggleCorners"
      >
        <Radius />
      </ToolButton>
      <ToolButton
        v-if="'border-radius' in values"
        variant="icon"
        :tooltip="$t('resetBorderRadius')"
        @click="emit('edit', { 'border-radius': undefined })"
      >
        <RotateCcw />
      </ToolButton>
    </div>
    <div
      v-if="independent && quad"
      class="pair"
    >
      <MetricField
        v-for="i in [0, 1, 3, 2]"
        :key="i"
        :label="names[i] + ' radius'"
        :short="names[i]"
        :value="quad[i]"
        @reset="emit('edit', { 'border-radius': undefined })"
        @edit="emit('edit', corner(i, $event)!)"
        @preview="emit('preview', corner(i, $event))"
      />
    </div>
    <div class="size-row">
      <MetricField
        :label="$t('opacity')"
        slider
        :max="100"
        :value="Math.round(Number(display('opacity') || 1) * 100)"
        @reset="emit('edit', { opacity: undefined })"
        @edit="emit('edit', { opacity: String($event / 100) })"
        @preview="
          emit('preview', $event === undefined ? undefined : { opacity: String($event / 100) })
        "
      />
      <ToolButton
        v-if="'opacity' in values"
        variant="icon"
        :tooltip="$t('resetOpacity')"
        @click="emit('edit', { opacity: undefined })"
      >
        <RotateCcw />
      </ToolButton>
    </div>
    <slot v-if="conflict === 'opacity' || conflict === 'border-radius'" />
  </div>
</template>
<style scoped>
.inline-metrics {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 7px;
}
.heading {
    border-top: 1px solid var(--edge);
    margin-top: 4px;
    padding-top: 9px;
}
.row {
    min-width: 0;
}
.size-row,
.pair {
    display: grid;
    align-items: center;
    gap: 6px;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
}
.dimension select {
    order: -1;
}
.unknown {
    color: var(--subtle-ui);
}
.size-row:has(button) {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 18px;
}
button {
    color: var(--subtle-ui);
    padding: 0;
    flex: none;
    width: 18px;
}
button[aria-pressed='true'],
button[title^='Reset'] {
    color: var(--signal);
}
</style>
