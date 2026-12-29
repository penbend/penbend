<script setup lang="ts">
import {
    ArrowDown,
    ArrowLeft,
    ArrowRight,
    ArrowUp,
    Columns2,
    Grid2X2,
    RotateCcw,
    Square,
} from '@lucide/vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { alignmentPoints, layoutFields } from '../../core/layout';
import { AlignmentGrid, SegmentedControl, SelectControl, ToolButton } from '../controls';
import { vOptionPreview } from '../review/optionPreview';

import type { ElementStyle } from '../../core/elementStyle';
import type { PropValue } from '../../core/model';
import type { Utility } from '../../core/utilities';
import type { DesignValues } from './designValues';

const { t } = useI18n();
const props = defineProps<{
    values: Record<string, PropValue>;
    styleValues: ElementStyle;
    fields?: Utility[];
    design?: DesignValues;
}>();
const emit = defineEmits<{
    preview: [changes?: Record<string, string | undefined>];
    change: [changes: Record<string, string | undefined>];
}>();
const controls = computed(() =>
    layoutFields.flatMap((field) => {
        const tw = props.fields?.find(
            ({ property, breakpoint, state }) =>
                property === field.property && ! breakpoint && ! state,
        );

        if (props.fields && ! tw) {
            return [];
        }

        const key = tw?.key ?? field.property;
        const raw = String(
            props.values[key] ?? tw?.current ?? props.styleValues[field.property] ?? '',
        );
        const options = field.options
            .map(([css, utility, label]) => ({ value: tw ? utility : css, label, css }))
            .filter((option) => ! tw || tw.choices.includes(option.value));
        const current = options.find((option) => option.value === raw);

        return [{ ...field, tw, key, options, current, raw, changed: key in props.values }];
    }),
);

type Control = (typeof controls.value)[number];

function field(name: string): (typeof controls.value)[number] | undefined {
    return controls.value.find((field) => field.property === name);
}

const display = computed(() => field('display'));
const direction = computed(() => field('flex-direction'));
const align = computed(() => field('align-items'));
const justify = computed(() => field('justify-content'));
const mode = computed(() => display.value?.current?.css || props.styleValues.display || 'block');
const flex = computed(() => mode.value.endsWith('flex'));
const grid = computed(() => mode.value.endsWith('grid'));
const displayIcons: Record<string, typeof Square> = {
    block: Square,
    flex: Columns2,
    grid: Grid2X2,
};
const arrowIcons: Record<string, typeof ArrowRight> = {
    row: ArrowRight,
    column: ArrowDown,
    'row-reverse': ArrowLeft,
    'column-reverse': ArrowUp,
};
const points = computed(() =>
    alignmentPoints(
        props.styleValues['flex-direction'] ?? 'row',
        props.styleValues['flex-wrap'] ?? 'nowrap',
        props.styleValues.direction === 'rtl',
    ).map(({ items, justify: mainAxis }) => {
        const main = justify.value?.options.find((option) => option.css === mainAxis);
        const cross = align.value?.options.find((option) => option.css === items);

        return {
            main,
            cross,
            on:
                !! main &&
                !! cross &&
                main.css === props.styleValues['justify-content'] &&
                cross.css === props.styleValues['align-items'],
        };
    }),
);

function edit(field: Control, value?: string): { [x: string]: string | undefined } {
    return { [field.key]: value === field.tw?.current ? undefined : value };
}

function select(field: Control, event: Event): void {
    emit('change', edit(field, (event.target as HTMLSelectElement).value || undefined));
}

function place(point: (typeof points.value)[number]): void {
    if (align.value && justify.value && point.main && point.cross) {
        emit('change', {
            ...edit(align.value, point.cross.value),
            ...edit(justify.value, point.main.value),
        });
    }
}

const selects = computed(() =>
    controls.value.filter((field) => {
        if (field === display.value || field === direction.value) {
            return false;
        }

        if (field.changed) {
            return true;
        }

        if (field.property === 'flex-wrap') {
            return flex.value;
        }

        if (field.property === 'grid-template-columns') {
            return grid.value;
        }

        return flex.value || grid.value;
    }),
);
const columnCount = computed(() => {
    const value = props.styleValues['grid-template-columns'];

    if (! value || value === 'none') {
        return '';
    }

    const sizes = value.split(/\s+/);

    return sizes.every((size) => size.endsWith('px')) ? sizes.length : '';
});

function defaultText(field: Control): string {
    if (field.changed) {
        return t('reset');
    }

    if (field.property === 'grid-template-columns') {
        if (props.design) {
            const tracks = props.design.source['grid-template-columns'];
            const repeat = tracks?.match(/^repeat\((auto-fill|auto-fit),/);

            return repeat ? repeat[1].replace('auto', 'Auto') : tracks || t('actualValue');
        }

        return columnCount.value ? 'Auto · ' + columnCount.value : 'Auto';
    }

    const actual = props.styleValues[field.property];
    const option = field.options.find((item) => item.css === actual);

    return option?.label || actual || (props.design ? t('actualValue') : t('fromCSS'));
}

const placement = computed(() =>
    selects.value.filter((field) => field === align.value || field === justify.value),
);
const options = computed(() => selects.value.filter((field) => ! placement.value.includes(field)));
const showPoints = computed(() => flex.value && align.value && justify.value);
const shadowed = computed(() =>
    controls.value.some(
        (field) => field.tw && (field.tw.shadowed || field.property in props.values),
    ),
);
</script>
<template>
  <div
    v-if="controls.length"
    class="layout"
    :class="{ separated: fields }"
    role="group"
    :aria-label="$t('layout')"
  >
    <div
      class="row layout-heading"
    >
      <h4
        class="grow"
      >
        {{ $t('layout') }}
      </h4>
      <span
        v-if="grid && columnCount"
        class="muted"
      >{{ columnCount }} {{ columnCount === 1 ? 'column' : 'columns' }}</span>
      <ToolButton
        v-if="fields && display?.changed"
        variant="icon"
        class="reset"
        :tooltip="$t('resetDisplay')"
        @click="emit('change', edit(display))"
      >
        <RotateCcw />
      </ToolButton>
    </div>
    <div
      v-if="display"
      class="row"
    >
      <SegmentedControl class="grow">
        <ToolButton
          v-for="opt in display.options.filter((o) => displayIcons[o.css])"
          :key="opt.value"
          :class="{ on: mode === opt.css }"
          :aria-pressed="mode === opt.css"
          :tooltip="opt.value"
          @click="emit('change', edit(display, opt.value))"
        >
          <component :is="displayIcons[opt.css]" />{{ opt.label }}
        </ToolButton>
      </SegmentedControl>
      <ToolButton
        v-if="!fields && display.changed"
        variant="icon"
        class="reset"
        :tooltip="$t('resetDisplay')"
        @click="emit('change', edit(display))"
      >
        <RotateCcw />
      </ToolButton>
    </div>
    <div
      v-if="direction && (flex || direction.changed)"
      class="row direction"
    >
      <span class="muted">{{ $t('direction') }}</span>
      <SegmentedControl class="grow">
        <ToolButton
          v-for="opt in direction.options"
          :key="opt.value"
          variant="icon"
          :tooltip="opt.label"
          :aria-pressed="
            direction.current?.value === opt.value ||
              (!direction.raw && styleValues['flex-direction'] === opt.css)
          "
          @click="emit('change', edit(direction, opt.value))"
        >
          <component :is="arrowIcons[opt.css]" />
        </ToolButton>
      </SegmentedControl>
      <ToolButton
        v-if="direction.changed"
        variant="icon"
        class="reset"
        :tooltip="$t('resetDirection')"
        @click="emit('change', edit(direction))"
      >
        <RotateCcw />
      </ToolButton>
    </div>
    <template
      v-for="(group, index) in [options, placement]"
      :key="index"
    >
      <div
        v-if="group.length"
        class="settings"
        :class="{ aligned: index === 1 && showPoints }"
      >
        <AlignmentGrid
          v-if="index === 1 && showPoints"
          :active="points.findIndex((p) => p.on)"
          :disabled="points.map((p) => !p.main || !p.cross)"
          @place="place(points[$event])"
        />
        <div
          v-for="f in group"
          :key="f.key"
          class="row choice"
        >
          <label
            class="muted"
            :for="f.key"
            :data-tooltip="design?.source[f.property] ?? f.label"
          >{{
            f === align ? 'Align' : f.label
          }}</label>
          <SelectControl
            :id="f.key"
            v-option-preview="
              (v) => emit('preview', v === undefined ? undefined : edit(f, v || undefined))
            "
            class="grow"
            :class="{ changed: f.changed }"
            :aria-description="design?.source[f.property]"
            :data-tooltip="design?.source[f.property]"
            :aria-label="fields ? $t('tailwindName', { name: f.label }) : f.label"
            :value="f.current?.value ?? ''"
            @change="select(f, $event)"
          >
            <option
              v-if="!f.current || f.tw?.current === ''"
              value=""
            >
              {{ defaultText(f) }}
            </option>
            <option
              v-for="opt in f.options"
              :key="opt.value"
              :data-divider="f === justify && opt.css === 'flex-end' ? '' : undefined"
              :value="opt.value"
            >
              {{ opt.label }}
            </option>
          </SelectControl>
          <ToolButton
            v-if="f.changed"
            variant="icon"
            class="reset"
            :tooltip="$t('resetName', { name: f.label })"
            @click="emit('change', edit(f))"
          >
            <RotateCcw />
          </ToolButton>
        </div>
      </div>
    </template>
    <p
      v-if="shadowed"
      class="muted"
    >
      {{ $t('inlineCSSOverridesSomeLayoutClasses') }}
    </p>
  </div>
</template>
<style scoped>
.layout,
.settings {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 7px;
}
.layout.separated {
    border-top: 1px solid var(--edge);
    padding-top: 10px;
    margin-top: 4px;
}
.layout-heading {
    min-height: 19px;
}
.layout .layout-heading button.reset {
    min-height: 24px;
}
.direction span,
.choice label {
    flex: 0 0 72px;
}
.choice select {
    width: 0;
}
.settings.aligned {
    grid-template-columns: 72px minmax(0, 1fr);
    gap: 6px;
    margin-top: 2px;
}
.aligned .points {
    grid-row: span 2;
}
.aligned .points :deep(button) {
    width: auto;
    height: auto;
    min-height: 0;
}
.aligned .choice label {
    flex-basis: 42px;
}
.layout {
    container-type: inline-size;
}
@container (max-width:248px) {
    .aligned .choice {
        flex-wrap: wrap;
        gap: 3px;
    }
    .aligned .choice label {
        flex-basis: 100%;
    }
}
.choice {
    min-width: 0;
}
.tabs button {
    gap: 4px;
}
.tabs button[aria-pressed='true'] {
    background: var(--active);
    color: var(--ink-ui);
    box-shadow: 0 1px 3px var(--shadow-panel);
}
.layout svg {
    width: 14px;
    height: 14px;
}
.reset {
    width: 24px;
    flex-shrink: 0;
    padding: 0;
    color: var(--signal);
}
.layout .control.changed {
    color: var(--signal);
}
</style>
