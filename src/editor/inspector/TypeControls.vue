<script setup lang="ts">
import {
    ALargeSmall,
    AlignCenter,
    AlignLeft,
    AlignRight,
    Italic,
    MoveHorizontal,
    MoveVertical,
    RotateCcw,
    Strikethrough,
    Underline,
} from '@lucide/vue';
import { computed } from 'vue';

import { type TypeKey, typeKeys } from '../../core/typography';
import { MetricField, SegmentedControl, SelectControl, ToolButton } from '../controls';
import FontPicker from '../fonts/FontPicker.vue';
import { vOptionPreview } from '../review/optionPreview';
import { type DesignValues, metricLabel } from './designValues';

const p = defineProps<{
    values: Partial<Record<TypeKey, string>>;
    design?: DesignValues;
    overrides?: Record<string, unknown>;
}>();
const emit = defineEmits<{
    edit: [key: TypeKey, value: string];
    reset: [keys: TypeKey[]];
    preview: [key: TypeKey, value?: string];
}>();
const changed = computed(() => typeKeys.filter((key) => p.overrides && key in p.overrides));
const weights = [
    'Thin',
    'Extra light',
    'Light',
    'Regular',
    'Medium',
    'Semibold',
    'Bold',
    'Extra bold',
    'Black',
];
const aligns = [
    ['left', AlignLeft],
    ['center', AlignCenter],
    ['right', AlignRight],
] as const;
const toggles = [
    ['Italic', 'font-style', 'italic', 'normal', Italic],
    ['Underline', 'text-decoration-line', 'underline', 'none', Underline],
    ['Strikethrough', 'text-decoration-line', 'line-through', 'none', Strikethrough],
] as const;
const measures = [
    ['font-size', 'Font size', ALargeSmall, 1, 400, 1],
    ['line-height', 'Line height', MoveVertical, 1, 9999, 1],
    ['letter-spacing', 'Letter spacing', MoveHorizontal, -100, 100, 0.1],
] as const;

function unitless(key: TypeKey): boolean {
    const source = p.design?.source[key];

    return key === 'line-height' && !! source && /^\d+(?:\.\d+)?$/.test(source);
}

function expression(key: TypeKey): string | undefined {
    const raw = p.design?.source[key];

    return unitless(key) || raw === 'inherit' ? undefined : metricLabel(raw);
}

function inherited(key: TypeKey): boolean {
    return !! p.design?.inherited.has(key) || p.design?.source[key] === 'inherit';
}

function amount(key: TypeKey): number | undefined {
    if (unitless(key)) {
        return Number(p.design?.source[key]);
    }

    const value = p.values[key];

    return value?.endsWith('px') ? Number(parseFloat(value).toFixed(2)) : undefined;
}

function defaultAmount(key: TypeKey): number {
    return key === 'line-height' ? (amount('font-size') ?? 0) * 1.2 : 0;
}

function formatMetric(key: TypeKey, value: number): string {
    return unitless(key) ? String(value) : value + 'px';
}

function resetMetric(key: TypeKey): void {
    if (p.overrides) {
        emit('reset', [key]);
    } else if (key !== 'font-size') {
        emit('edit', key, '');
    }
}

function select(key: TypeKey, event: Event): void {
    emit('edit', key, (event.target as HTMLSelectElement).value);
}
</script>
<template>
  <div class="type-controls">
    <div class="row">
      <h4 class="grow">
        {{ $t('typography') }}
      </h4>
      <ToolButton
        v-if="changed.length"
        variant="icon"
        :tooltip="$t('resetTypography')"
        @click="emit('reset', changed)"
      >
        <RotateCcw />
      </ToolButton>
    </div>
    <FontPicker
      :label="$t('font')"
      :value="values['font-family']"
      :inherited="inherited('font-family')"
      @select="emit('edit', 'font-family', $event)"
      @preview="emit('preview', 'font-family', $event)"
    />
    <div class="type-grid">
      <SelectControl
        v-option-preview="(v) => emit('preview', 'font-weight', v)"
        :aria-label="$t('fontWeight')"
        :class="{ inherited: inherited('font-weight') }"
        :value="values['font-weight']"
        @change="select('font-weight', $event)"
      >
        <option
          v-if="!/^[1-9]00$/.test(values['font-weight'] ?? '')"
          disabled
        >
          {{ values['font-weight'] }}
        </option>
        <option
          v-for="(w, i) in weights"
          :key="w"
          :data-divider="i === 2 || i === 5 ? '' : undefined"
          :value="(i + 1) * 100"
        >
          {{ w }}
        </option>
      </SelectControl>
      <MetricField
        v-for="[key, label, icon, min, max, step] in measures"
        :key="key"
        :label="label"
        :property="key"
        :changed="changed.includes(key)"
        :inherited="inherited(key)"
        :expression="expression(key)"
        :empty="amount(key) === undefined"
        :value="amount(key) ?? defaultAmount(key)"
        :placeholder="key === 'letter-spacing' ? '0' : $t('auto')"
        :min="unitless(key) ? 0.01 : min"
        :max="unitless(key) ? 99 : max"
        :step="unitless(key) ? 0.01 : step"
        :precision="unitless(key) ? 3 : 2"
        :pixels-per-step="2"
        :unit="unitless(key) ? '×' : $t('px')"
        @edit="emit('edit', key, formatMetric(key, $event))"
        @preview="emit('preview', key, $event === undefined ? undefined : formatMetric(key, $event))"
        @reset="resetMetric(key)"
      >
        <template #label>
          <i
            class="type-drag"
            :data-tooltip="label + ' · Drag to adjust'"
          >
            <component :is="icon" />
          </i>
        </template>
      </MetricField>
    </div>
    <div class="type-grid">
      <SegmentedControl>
        <ToolButton
          v-for="[side, icon] in aligns"
          :key="side"
          variant="icon"
          :tooltip="$t('alignTextName', { name: side })"
          :aria-label="$t('alignTextName', { name: side })"
          :class="{
            on:
              values['text-align'] === side ||
              (side === 'left' && values['text-align'] === 'start'),
          }"
          :aria-pressed="values['text-align'] === side"
          @click="emit('edit', 'text-align', side)"
        >
          <component :is="icon" />
        </ToolButton>
      </SegmentedControl>
      <SegmentedControl>
        <ToolButton
          v-for="[label, key, on, off, icon] in toggles"
          :key="label"
          variant="icon"
          :tooltip="label"
          :aria-label="label"
          :class="{ on: values[key] === on }"
          :aria-pressed="values[key] === on"
          @click="emit('edit', key, values[key] === on ? off : on)"
        >
          <component :is="icon" />
        </ToolButton>
      </SegmentedControl>
    </div>
  </div>
</template>
<style scoped>
.type-controls,
.type-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 7px;
}
.type-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
}
.type-grid :deep(.metric:has(strong):not(:focus-within) input),
.type-grid :deep(.metric:has(strong):not(:focus-within) small:last-child) {
    opacity: 0;
}
.type-grid .type-drag {
    display: flex;
    cursor: ew-resize;
    touch-action: none;
    padding: 4px;
    margin-left: -4px;
}
.type-controls .inherited {
    color: var(--subtle-ui);
}
.type-grid .tabs {
    margin: 0;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
}
.type-grid .tabs button {
    padding: 0;
    justify-content: center;
}
</style>
