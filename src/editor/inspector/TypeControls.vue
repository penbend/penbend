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
import { computed, ref } from 'vue';

import { fonts, type TypeKey, typeKeys } from '../../core/appearance';
import { ControlGroup, InputControl, SegmentedControl, SelectControl, ToolButton } from '../../ui';
import { useFieldDrag } from '../../ui/composables/useInspectorDrag';
import { vOptionPreview } from '../review/optionPreview';

const p = defineProps<{
    values: Partial<Record<TypeKey, string>>;
    overrides?: Record<string, unknown>;
}>();
const emit = defineEmits<{
    edit: [key: TypeKey, value: string];
    reset: [keys: TypeKey[]];
    preview: [key: TypeKey, value?: string];
}>();
const changed = computed(() => typeKeys.filter((key) => p.overrides && key in p.overrides));
const family = computed(() => {
    const raw = p.values['font-family'] || 'Inherited';
    const first = raw.split(',')[0].trim().replaceAll('"', '');

    return fonts.includes(first) ? first : raw;
});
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

type Metric = (typeof measures)[number];

const active = ref<{ key: TypeKey; value: string }>();
// A preview can remeasure the previous edit while the next field is still focused.
const typing = ref<{ key: TypeKey; value: string }>();

function recordInput(key: TypeKey, event: Event): void {
    typing.value = { key, value: (event.target as HTMLInputElement).value };
}

function pixels(key: TypeKey): number | '' {
    const value = active.value?.key === key ? active.value.value : p.values[key];

    return value?.endsWith('px') ? Number(parseFloat(value).toFixed(2)) : '';
}

function bounded(amount: number, metric: Metric): string {
    return Number(Math.max(metric[3], Math.min(metric[4], amount)).toFixed(2)) + 'px';
}

function enter(metric: Metric, event: Event): void {
    const key = metric[0];
    const input = event.target as HTMLInputElement;

    if (! input.value) {
        if (p.overrides) {
            emit('reset', [key]);
        } else if (key !== 'font-size') {
            emit('edit', key, '');
        } else {
            input.value = String(pixels(key));
        }

        return;
    }

    const value = bounded(input.valueAsNumber, metric);
    input.value = String(parseFloat(value));
    emit('edit', key, value);
}

function select(key: TypeKey, event: Event): void {
    emit('edit', key, (event.target as HTMLSelectElement).value);
}

const { drag, onLabelClick } = useFieldDrag();

function scrub(event: PointerEvent, metric: Metric): void {
    const key = metric[0];
    const initial = pixels(key) || (key === 'line-height' ? Number(pixels('font-size')) * 1.2 : 0);

    function move(ev: PointerEvent): void {
        if (ev.pointerId !== event.pointerId) {
            return;
        }

        const deltaX = ev.clientX - event.clientX;

        if (! active.value && Math.abs(deltaX) < 2) {
            return;
        }

        const value = bounded(initial + Math.round(deltaX / 2) * metric[5], metric);
        active.value = { key, value };
        emit('preview', key, value);
    }

    drag(event, move, (abort) => {
        const final = active.value;
        active.value = undefined;

        if (! final) {
            return;
        }

        emit('preview', key);

        if (! abort && parseFloat(final.value) !== initial) {
            emit('edit', key, final.value);
        }
    });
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
    <SelectControl
      v-option-preview="(v) => emit('preview', 'font-family', v)"
      :aria-label="$t('font')"
      :title="family"
      :value="family"
      @change="select('font-family', $event)"
    >
      <option
        v-if="!fonts.includes(family)"
        disabled
        :value="family"
      >
        {{ family.split(',')[0].replaceAll('"', '') }}
      </option>
      <option
        v-for="name in fonts"
        :key="name"
        :data-divider="name === 'system-ui' || name === 'Courier New' ? '' : undefined"
        :style="{ fontFamily: name }"
        :value="name"
      >
        {{ name }}
      </option>
    </SelectControl>
    <div class="type-grid">
      <SelectControl
        v-option-preview="(v) => emit('preview', 'font-weight', v)"
        :aria-label="$t('fontWeight')"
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
      <ControlGroup
        v-for="metric in measures"
        :key="metric[0]"
        v-memo="[pixels(metric[0]), changed.includes(metric[0]), active?.key]"
        :class="{ changed: changed.includes(metric[0]) || active?.key === metric[0] }"
      >
        <i
          class="type-drag"
          :title="metric[1] + ' · Drag to adjust'"
          @pointerdown.left.prevent="scrub($event, metric)"
          @click="onLabelClick"
        >
          <component :is="metric[2]" />
        </i>
        <InputControl
          variant="bare"
          type="number"
          :aria-label="metric[1]"
          :title="metric[1]"
          :min="metric[3]"
          :max="metric[4]"
          :step="metric[5]"
          :value="typing?.key === metric[0] ? typing.value : pixels(metric[0])"
          :placeholder="metric[0] === 'letter-spacing' ? '0' : 'Auto'"
          @input="recordInput(metric[0], $event)"
          @change="enter(metric, $event)"
          @blur="typing = undefined"
        />
        <small>{{ $t('px') }}</small>
      </ControlGroup>
    </div>
    <div class="type-grid">
      <SegmentedControl>
        <ToolButton
          v-for="[side, icon] in aligns"
          :key="side"
          variant="icon"
          :tooltip="'Align text ' + side"
          :aria-label="'Align text ' + side"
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
.type-grid .type-drag {
    display: flex;
    cursor: ew-resize;
    touch-action: none;
    padding: 4px;
    margin-left: -4px;
}
.type-grid .type-drag:hover,
.type-grid .changed {
    color: var(--signal);
}
.type-grid small {
    font-size: 10px;
    opacity: 0.8;
}
.type-grid input {
    font-variant-numeric: tabular-nums;
    appearance: textfield;
}
.type-grid input::-webkit-inner-spin-button {
    appearance: none;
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
