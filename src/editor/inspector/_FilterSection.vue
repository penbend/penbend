<script setup lang="ts">
import { Gauge } from '@lucide/vue';
import { computed } from 'vue';

import { hiddenKey } from '../../core/elementStyle';
import { type Filter, type FilterName, filters, readFilters, writeFilters } from '../../core/paint';
import { MetricField, PanelSection, SelectControl } from '../controls';
import PaintActions from './_PaintActions.vue';
import { type Part, readParts, replacePart, type Styles, writeParts } from './appearance';
import { type StyleEmits, useStyleFields } from './useStyleFields';

import type { StyleChanges } from './styleEdits';

const props = defineProps<{ values: Styles; changed: boolean }>();
const emit = defineEmits<StyleEmits>();
const fields = useStyleFields(emit);

const key = 'filter';
const names = Object.keys(filters) as FilterName[];
const parts = computed(() => readParts(props.values, key, readFilters));

function change(part: Part<Filter>, item?: Filter, hidden = part.hidden): StyleChanges {
    const next = item && { item, hidden };

    return writeParts(key, replacePart(parts.value!, part, next), writeFilters);
}

function filter(name: FilterName): Filter {
    return { name, amount: filters[name].initial };
}

// Offer a filter that is not in use.
function add(): void {
    const used = parts.value!.map((part) => part.item.name);
    const name = names.find((name) => ! used.includes(name)) ?? names[0];
    emit(
        'edit',
        writeParts(key, [...parts.value!, { item: filter(name), hidden: false }], writeFilters),
    );
}

function choose(part: Part<Filter>, event: Event): void {
    emit('edit', change(part, filter((event.target as HTMLSelectElement).value as FilterName)));
}
</script>

<template>
  <PanelSection
    :label="$t('filters')"
    :item="$t('filter')"
    :empty="parts?.length === 0"
    :addable="!!parts"
    :changed="changed"
    @add="add"
    @reset="emit('edit', { [key]: undefined, [hiddenKey(key)]: undefined })"
  >
    <div
      v-if="!parts"
      class="row"
    >
      <span class="muted grow truncate">{{ $t('custom') }}</span>
      <PaintActions
        :name="$t('filter').toLowerCase()"
        :hidden="false"
        @toggle="emit('edit', { [key]: 'none', [hiddenKey(key)]: values[key] })"
        @remove="emit('edit', { [key]: 'none', [hiddenKey(key)]: undefined })"
      />
    </div>
    <div
      v-for="(part, index) in parts"
      :key="index"
      class="row"
    >
      <div class="pair">
        <SelectControl
          :aria-label="$t('filter')"
          :value="part.item.name"
          @change="choose(part, $event)"
        >
          <option
            v-for="name in names"
            :key="name"
            :value="name"
          >
            {{ $t('filterNames.' + name) }}
          </option>
        </SelectControl>
        <MetricField
          :label="$t('filterNames.' + part.item.name)"
          :min="part.item.name === 'hue-rotate' ? -360 : 0"
          :max="filters[part.item.name].max"
          :precision="2"
          :unit="filters[part.item.name].unit === 'deg' ? '°' : filters[part.item.name].unit"
          :value="part.item.amount"
          v-on="fields.number((amount) => change(part, { ...part.item, amount }))"
        >
          <template #label>
            <Gauge />
          </template>
        </MetricField>
      </div>
      <PaintActions
        :name="$t('filterNames.' + part.item.name).toLowerCase()"
        :hidden="part.hidden"
        @toggle="emit('edit', change(part, part.item, !part.hidden))"
        @remove="emit('edit', change(part))"
      />
    </div>
    <slot />
  </PanelSection>
</template>
