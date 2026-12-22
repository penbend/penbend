<script setup lang="ts">
import { Minus, Plus, RotateCcw } from '@lucide/vue';
import { computed } from 'vue';

import { borderKeys, borderValue, computedColor, type ElementStyle } from '../../core/elementStyle';
import { ColorField, MetricField, SelectControl, ToolButton } from '../controls';

import type { PropValue } from '../../core/model';
import type { StyleChanges } from './styleEdits';

const props = defineProps<{
    values: Record<string, PropValue>;
    styleValues: ElementStyle;
    tokens: Record<string, string>;
}>();
const emit = defineEmits<{ edit: [changes: StyleChanges]; preview: [changes?: StyleChanges] }>();

const borders = ['solid', 'dashed', 'dotted', 'double'];
const shadows = [
    { label: 'none', value: 'none' },
    { label: 'shadowSmall', value: '0 1px 3px #0000001a' },
    { label: 'shadowMedium', value: '0 4px 12px #00000026' },
    { label: 'shadowLarge', value: '0 12px 32px #00000033' },
];
const hasBorderEdit = computed(() => borderKeys.some((key) => key in props.values));
const borderWidth = computed(() => props.styleValues['border-width'] ?? '0px');
const borderStyle = computed(() => borderValue(props.styleValues, 'border-style') ?? '');
const borderColor = computed(() =>
    computedColor(borderValue(props.styleValues, 'border-color') ?? ''),
);
const hasBorder = computed(() => ! /^(0px\s*)+$/.test(borderWidth.value));
const shadow = computed(() =>
    String(props.values['box-shadow'] ?? props.styleValues['box-shadow'] ?? 'none'),
);
const customShadow = computed(() => ! shadows.some((option) => option.value === shadow.value));
const blur = computed(() => {
    const filter = props.styleValues.filter ?? 'none';

    if (filter === 'none') {
        return 0;
    }

    // Leave compound filters intact when the simple control cannot represent them.
    const match = /^blur\(([\d.]+)px\)$/.exec(filter);

    return match ? Number(match[1]) : undefined;
});

function toggleBorder(): void {
    if (hasBorder.value) {
        emit('edit', { 'border-width': '0' });
    } else {
        emit('edit', { 'border-width': '1px', 'border-style': 'solid' });
    }
}

function blurValue(value: number): string {
    return value ? 'blur(' + value + 'px)' : 'none';
}
</script>

<template>
  <div class="row after-layout">
    <h4 class="grow">
      {{ $t('border') }}
    </h4>
    <ToolButton
      v-if="hasBorderEdit"
      variant="icon"
      :tooltip="$t('resetBorder')"
      @click="emit('edit', { 'border-width': undefined, 'border-color': undefined, 'border-style': undefined })"
    >
      <RotateCcw />
    </ToolButton>
    <ToolButton
      variant="icon"
      :tooltip="hasBorder ? $t('removeBorder') : $t('addBorder')"
      @click="toggleBorder"
    >
      <Minus v-if="hasBorder" />
      <Plus v-if="!hasBorder" />
    </ToolButton>
  </div>
  <template v-if="hasBorder">
    <div class="grid grid-cols-2 gap-2">
      <MetricField
        :label="$t('strokeWidth')"
        short="px"
        :max="999"
        :precision="2"
        :mixed="borderWidth.includes(' ')"
        :value="parseFloat(borderWidth) || 0"
        @edit="emit('edit', { 'border-width': $event + 'px' })"
        @preview="emit('preview', $event === undefined ? undefined : { 'border-width': $event + 'px' })"
        @reset="emit('edit', { 'border-width': undefined })"
      />
      <SelectControl
        :aria-label="$t('borderStyle')"
        :value="borderStyle"
        @change="emit('edit', { 'border-style': ($event.target as HTMLSelectElement).value })"
      >
        <option
          v-if="!borders.includes(borderStyle)"
          :value="borderStyle"
          disabled
        >
          {{ $t('custom') }}
        </option>
        <option
          v-for="name in borders"
          :key="name"
          :value="name"
        >
          {{ $t(name) }}
        </option>
      </SelectControl>
    </div>
    <ColorField
      project
      :label="$t('strokeColor')"
      :value="String(values['border-color'] ?? (borderColor || $t('mixed')))"
      :resolved="borderColor"
      :tokens="tokens"
      :reset="'border-color' in values"
      @edit="emit('edit', { 'border-color': $event })"
      @preview="emit('preview', $event === undefined ? undefined : { 'border-color': $event })"
      @reset="emit('edit', { 'border-color': undefined })"
    />
  </template>
  <h4 class="after-layout">
    {{ $t('effects') }}
  </h4>
  <div class="row">
    <label class="prop grow">
      {{ $t('shadow') }}
      <SelectControl
        :aria-label="$t('shadow')"
        :value="shadow"
        @change="emit('edit', { 'box-shadow': ($event.target as HTMLSelectElement).value })"
      >
        <option
          v-if="customShadow"
          :value="shadow"
          disabled
        >{{ $t('custom') }}</option>
        <option
          v-for="option in shadows"
          :key="option.label"
          :value="option.value"
        >{{ $t(option.label) }}</option>
      </SelectControl>
    </label>
    <ToolButton
      v-if="'box-shadow' in values"
      variant="icon"
      :tooltip="$t('resetShadow')"
      @click="emit('edit', { 'box-shadow': undefined })"
    >
      <RotateCcw />
    </ToolButton>
  </div>
  <div
    v-if="blur !== undefined"
    class="row"
  >
    <MetricField
      class="grow"
      :label="$t('blur')"
      :value="blur"
      :max="999"
      :precision="2"
      @preview="emit('preview', $event === undefined ? undefined : { filter: blurValue($event) })"
      @edit="emit('edit', { filter: blurValue($event) })"
      @reset="emit('edit', { filter: undefined })"
    />
    <ToolButton
      v-if="'filter' in values"
      variant="icon"
      :tooltip="$t('resetBlur')"
      @click="emit('edit', { filter: undefined })"
    >
      <RotateCcw />
    </ToolButton>
  </div>
</template>

<style scoped>
.after-layout {
    border-top: 1px solid var(--edge);
    padding-top: 8px;
}
</style>
