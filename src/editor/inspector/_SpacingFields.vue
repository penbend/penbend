<script setup lang="ts">
import { RotateCcw, SquareDashed } from '@lucide/vue';
import { computed, ref } from 'vue';

import { type ElementStyle, validStyle } from '../../core/elementStyle';
import { InputControl, MetricField, ToolButton } from '../controls';
import { type DesignValues, metricLabel } from './designValues';

import type { PropValue } from '../../core/model';
import type { StyleChanges } from './styleEdits';

const props = defineProps<{
    design?: DesignValues;
    kind: 'margin' | 'padding';
    values: Record<string, PropValue>;
    styleValues: ElementStyle;
    stops: (property: string) => number[];
}>();
const emit = defineEmits<{ edit: [changes: StyleChanges]; preview: [changes?: StyleChanges] }>();
const sides = ['top', 'right', 'bottom', 'left'] as const;

type Side = (typeof sides)[number];

const expanded = ref(false);
const typing = ref<{ side: Side; value: string }>();
const margin = props.kind === 'margin';

function property(side: Side): keyof ElementStyle {
    return `${props.kind}-${side}`;
}

function display(side: Side): string {
    const key = property(side);

    return String(props.values[key] ?? props.styleValues[key] ?? '0px');
}

function pixels(side: Side): number {
    // A drag can start before the preview reports a just-entered pixel value.
    const value = display(side);
    const measured = props.styleValues[property(side)];

    return parseFloat(value.endsWith('px') ? value : (measured ?? '')) || 0;
}

function expression(side: Side): string | undefined {
    return metricLabel(props.design?.source[property(side)]);
}

const uniform = computed(() =>
    sides.every(
        (side) => display(side) === display('top') && expression(side) === expression('top'),
    ),
);
const separate = computed(() => expanded.value || ! uniform.value);
const visible = computed(() => (separate.value ? sides : [sides[0]]));
const changed = computed(
    () => sides.some((side) => property(side) in props.values) || props.kind in props.values,
);

function patch(side: Side, value?: string): StyleChanges {
    const edges = separate.value ? [side] : sides;

    return Object.fromEntries(edges.map((edge) => [property(edge), value]));
}

function reset(): void {
    const keys = sides.map(property);
    emit('edit', Object.fromEntries(keys.map((key) => [key, undefined])));
}

function marginText(side: Side, live?: number): string {
    if (live !== undefined) {
        return live + 'px';
    }

    return typing.value?.side === side ? typing.value.value : display(side);
}

function cancel(side: Side, event: KeyboardEvent): void {
    const input = event.target as HTMLInputElement;
    typing.value = undefined;
    input.value = marginText(side);
    input.blur();
}

function editMargin(side: Side, event: Event): void {
    const input = event.target as HTMLInputElement;
    const raw = input.value.trim();
    const value = raw === 'auto' || raw.endsWith('px') ? raw : raw + 'px';

    if (! raw || validStyle(property(side), value)) {
        emit('edit', patch(side, raw ? value : undefined));
    } else {
        input.value = display(side);
    }
}

function nudge(side: Side, event: KeyboardEvent): void {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') {
        return;
    }

    event.preventDefault();
    const input = event.target as HTMLInputElement;
    const amount = parseFloat(input.value) || 0;
    const delta = (event.shiftKey ? 10 : 1) * (event.key === 'ArrowUp' ? 1 : -1);
    input.value =
        Math.max(-9999.99, Math.min(9999.99, amount + delta))
            .toFixed(2)
            .replace(/\.00$/, '') + 'px';
    typing.value = { side, value: input.value };
    editMargin(side, event);
}
</script>
<template>
  <div
    :class="{ separate }"
    class="edges"
  >
    <span
      v-if="separate"
      class="muted grow"
    >{{ $t(kind) }}</span>
    <div class="fields">
      <div
        v-for="side in visible"
        :key="side"
        class="row min-w-0"
      >
        <MetricField
          :label="$t(kind) + (separate ? ' ' + side : '')"
          :short="separate ? side[0].toUpperCase() + side.slice(1) : undefined"
          :value="pixels(side)"
          :property="separate ? property(side) : kind"
          :expression="expression(side)"
          :inherited="design?.inherited.has(property(side)) || design?.inherited.has(kind)"
          :min="margin ? -9999.99 : 0"
          :max="9999.99"
          :precision="2"
          :stops="margin ? undefined : stops(separate ? property(side) : 'padding')"
          @preview="emit('preview', $event === undefined ? undefined : patch(side, $event + 'px'))"
          @edit="emit('edit', patch(side, $event + 'px'))"
          @reset="emit('edit', patch(side))"
        >
          <template
            v-if="margin"
            #default="{ live }"
          >
            <InputControl
              variant="bare"
              :aria-label="$t(kind) + (separate ? ' ' + side : '')"
              :aria-description="$t('marginInput')"
              :data-tooltip="$t('marginInput')"
              :value="marginText(side, live)"
              @input="typing = {side, value: ($event.target as HTMLInputElement).value}"
              @blur="typing = undefined"
              @keydown="nudge(side, $event)"
              @keydown.esc.stop="cancel(side, $event)"
              @change="editMargin(side, $event)"
            />
          </template>
        </MetricField>
        <ToolButton
          v-if="separate && property(side) in values"
          variant="icon"
          :tooltip="$t('resetName', { name: property(side) })"
          @click="emit('edit', patch(side))"
        >
          <RotateCcw />
        </ToolButton>
      </div>
    </div>
    <div class="row">
      <ToolButton
        v-if="uniform"
        variant="icon"
        :tooltip="$t(separate ? 'uniformSides' : 'independentSides', {group: kind})"
        :aria-pressed="separate"
        @click="expanded = !expanded"
      >
        <SquareDashed />
      </ToolButton>
      <ToolButton
        v-if="changed"
        variant="icon"
        :tooltip="$t('resetName', { name: kind })"
        @click="reset"
      >
        <RotateCcw />
      </ToolButton>
    </div>
  </div>
</template>
<style scoped>
.edges, .fields {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 6px;
}
.fields {
    grid-template-columns: minmax(0, 1fr);
}
.separate .fields {
    grid-column: 1 / -1;
    grid-row: 2;
    grid-template-columns: repeat(2, minmax(0, 1fr));
}
button {
    color: var(--subtle-ui);
    padding: 0;
    flex: none;
    width: 24px;
}
</style>
