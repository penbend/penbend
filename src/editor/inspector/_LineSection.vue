<script setup lang="ts">
import { Menu, SlidersVertical, SquareSquare } from '@lucide/vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { borderValue, computedColor, hiddenKey, lineStyles } from '../../core/elementStyle';
import {
    ColorField,
    type DropdownItem,
    DropdownMenu,
    MetricField,
    PanelSection,
    SelectControl,
} from '../controls';
import PaintActions from './_PaintActions.vue';
import {
    type BorderSide,
    borderSides,
    isOff,
    readWidths,
    sideOf,
    type Styles,
    toggleStyle,
    widthsFor,
} from './appearance';
import { type StyleEmits, useStyleFields } from './useStyleFields';

// A border and an outline are the same kind of line. A border can be on one side, and an outline
// has a distance.
const props = defineProps<{
    kind: 'border' | 'outline';
    values: Styles;
    changed: boolean;
    tokens: Record<string, string>;
    palette?: string[];
    project?: boolean;
}>();
const emit = defineEmits<StyleEmits>();
const fields = useStyleFields(emit);
const { t } = useI18n();

const key = {
    width: props.kind + '-width',
    style: props.kind + '-style',
    color: props.kind + '-color',
};
const hidden = computed(() => isOff(props.values, key.width));
const widthKey = computed(() => (hidden.value ? hiddenKey(key.width) : key.width));
const width = computed(() => props.values[widthKey.value] ?? '0px');
const widths = computed(() => readWidths(width.value));
const style = computed(() => read(key.style) ?? '');
const color = computed(() => computedColor(read(key.color) ?? ''));
const side = computed(() => sideOf(width.value));
const size = computed(() => Math.max(...widths.value));
const mixed = computed(() => new Set(widths.value.filter(Boolean)).size > 1);
const empty = computed(() => ! size.value || (! hidden.value && style.value === 'none'));
const name = computed(() => t(props.kind).toLowerCase());

const styles = computed<DropdownItem[]>(() =>
    lineStyles.map((name) => ({
        label: t(name),
        checked: name === style.value,
        action: () => emit('edit', { [key.style]: name }),
    })),
);

// The sides without a line also have a style and a color.
function read(property: string): string | undefined {
    return property === 'border-style' || property === 'border-color'
        ? borderValue({ ...props.values, 'border-width': width.value }, property)
        : props.values[property];
}

function add(): void {
    emit('edit', {
        [key.width]: '1px',
        [key.style]: 'solid',
        ...(props.project && color.value ? {} : { [key.color]: '#000000' }),
    });
}

function resize(value: number): string {
    return side.value === 'custom'
        ? widths.value.map((current) => (current ? value : 0) + 'px').join(' ')
        : widthsFor(side.value, value);
}

function chooseSide(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as BorderSide;
    emit('edit', { [widthKey.value]: widthsFor(value, size.value) });
}

const unset = Object.fromEntries(
    [
        ...Object.values(key),
        hiddenKey(key.width),
        ...(props.kind === 'outline' ? ['outline-offset'] : []),
    ].map((property) => [property, undefined]),
);
</script>

<template>
  <PanelSection
    :label="$t(kind)"
    :empty="empty"
    :changed="changed"
    @add="add"
    @reset="emit('edit', unset)"
  >
    <template #actions>
      <DropdownMenu
        :label="$t(kind + 'Style')"
        :items="styles"
      >
        <SlidersVertical />
      </DropdownMenu>
    </template>
    <div class="row">
      <div class="pair">
        <MetricField
          :label="$t(kind + 'Width')"
          :property="kind + '-width'"
          :max="999"
          :precision="2"
          :mixed="mixed"
          :value="size"
          v-on="fields.number((value) => ({ [widthKey]: resize(value) }))"
        >
          <template #label>
            <Menu />
          </template>
        </MetricField>
        <SelectControl
          v-if="kind === 'border'"
          :aria-label="$t('borderSide')"
          :value="side"
          @change="chooseSide"
        >
          <option value="all">
            {{ $t('allSides') }}
          </option>
          <option
            v-for="edge in borderSides"
            :key="edge"
            :value="edge"
          >
            {{ $t(edge) }}
          </option>
          <option
            v-if="side === 'custom'"
            value="custom"
            disabled
          >
            {{ $t('custom') }}
          </option>
        </SelectControl>
        <MetricField
          v-if="kind === 'outline'"
          :label="$t('outlineOffset')"
          :min="-999"
          :max="999"
          :precision="2"
          :value="parseFloat(values['outline-offset'] ?? '0')"
          v-on="fields.number((value) => ({ 'outline-offset': value + 'px' }))"
        >
          <template #label>
            <SquareSquare />
          </template>
        </MetricField>
      </div>
      <PaintActions
        :name="name"
        :hidden="hidden"
        @toggle="emit('edit', toggleStyle(values, key.width, '0px'))"
        @remove="emit('edit', { ...unset, [key.width]: '0px' })"
      />
    </div>
    <ColorField
      :label="$t(kind + 'Color')"
      :project="project"
      :value="color || $t('mixed')"
      :tokens="tokens"
      :palette="palette"
      v-on="fields.color((value) => ({ [key.color]: value }))"
    />
    <slot />
  </PanelSection>
</template>
