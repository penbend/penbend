<script setup lang="ts">
import {
    ArrowDown,
    ArrowUp,
    Copy,
    Link2,
    Minus,
    Plus,
    RotateCcw,
    Trash2,
    Unlink,
} from '@lucide/vue';
import { computed, useTemplateRef } from 'vue';

import { alignmentPoints } from '../../core/layout';
import {
    type Breakpoint,
    constrained,
    frameTags,
    layoutKeys,
    limits,
    textTags,
} from '../../core/model';
import {
    blockedLayer,
    descendants,
    type Layer,
    local,
    node,
    ordered,
    type Page,
    photos,
    photoUrl,
} from '../../core/model';
import { textStyle, typePatch } from '../../core/typography';
import {
    AlignmentGrid,
    ColorField,
    DecimalInput,
    hexColor,
    InputControl,
    MetricField,
    SegmentedControl,
    SelectControl,
    TextareaControl,
    ToolButton,
} from '../controls';
import { componentHeights, inlineWidths } from '../preview/session';
import { vOptionPreview } from '../review/optionPreview';
import AppSection from './_AppSection.vue';
import EdgeFields from './EdgeFields.vue';
import MetricLinks from './MetricLinks.vue';
import PropEditor from './PropEditor.vue';
import TypeControls from './TypeControls.vue';

import type { MetricKey } from '../../core/metrics';

const p = defineProps<{
    page: Page;
    layer: Layer;
    rendered?: { w: number; h: number; localPosition?: { x: number; y: number } } | null;
    breakpoint: Breakpoint | 'base';
    rootLocked?: boolean;
}>();
const emit = defineEmits<{
    bindMetric: [key: MetricKey, name: string, value?: number];
    patch: [value: Partial<Layer>];
    preview: [value?: Partial<Layer>];
    createToken: [key: 'fill' | 'border', name: string, value: string];
    browse: [];
    scope: [key: Breakpoint | 'base'];
    resetSlot: [name: string];
    resetScope: [key?: (typeof layoutKeys)[number]];
    duplicate: [];
    remove: [];
    order: [step: -1 | 1];
    parent: [id: string | null];
}>();
const localOverrides = computed(() => {
    const overrides = p.breakpoint === 'base' ? undefined : p.layer.responsive?.[p.breakpoint];

    return layoutKeys.filter((property) => overrides && property in overrides);
});

function prettyKey(key: string): string {
    const labels: Record<string, string> = {
        w: 'Width',
        h: 'Height',
        items: 'Align',
        justify: 'Distribute',
        size: 'Font size',
        weight: 'Font weight',
        spacing: 'Tracking',
    };

    return (
        labels[key] ??
        key[0].toUpperCase() +
            key.slice(1).replace(/[A-Z]/g, (letter) => ' ' + letter.toLowerCase())
    );
}

const frames = computed(() => {
    const excluded = new Set([
        p.layer.id,
        ...descendants(p.page, p.layer.id).map((layer) => layer.id),
    ]);

    return ordered(p.page).filter(
        (layer) =>
            layer.kind === 'frame' && ! blockedLayer(p.page, layer.id) && ! excluded.has(layer.id),
    );
});
const points = computed(() => alignmentPoints(p.layer.layout));
const activePoint = computed(() =>
    points.value.findIndex(
        ({ items, justify }) =>
            items === (p.layer.items ?? 'flex-start') &&
            justify === (p.layer.justify ?? 'flex-start'),
    ),
);
const siblings = computed(() =>
    p.page.nodes.filter((currentLayer) => currentLayer.parent === p.layer.parent),
);
const auto = computed(
    () =>
        !! p.layer.slotName || (!! p.layer.parent && node(p.page, p.layer.parent)?.layout !== 'free'),
);
const gridParent = computed(() => {
    const parent = node(p.page, p.layer.parent);

    return parent?.layout === 'grid' ? parent : null;
});

function limitStart(key: (typeof limits)[number]): number {
    const axis = key.endsWith('Width') ? 'w' : 'h';

    return p.layer[key] ?? Math.round(dimension(axis));
}

function previewMetric(key: keyof Layer, value?: number): void {
    emit('preview', value === undefined ? undefined : { [key]: value });
}

function columnGap(value?: number): Partial<Layer> | undefined {
    if (value !== undefined) {
        return { gap: value, rowGap: p.layer.rowGap ?? p.layer.gap };
    }
}

function limit(key: (typeof limits)[number], event: Event): void {
    const input = event.target as HTMLInputElement;
    const value =
        input.value === '' ? null : Math.min(9999, Math.max(0, Math.round(Number(input.value))));
    input.value = value === null ? '' : String(value);
    emit('patch', { [key]: value });
}

const text = computed(() => p.layer.kind === 'text');
const tokens = computed(() =>
    Object.fromEntries(Object.entries(p.page.tokens).map(([key, value]) => ['--' + key, value])),
);
const palette = computed(() => {
    const colors = new Set<string>();

    for (const layer of p.page.nodes) {
        if (layer.source) {
            continue;
        }

        for (const value of [layer.fill, ...(layer.stroke ? [layer.border] : [])]) {
            const hex = hexColor(value);

            if (hex) {
                colors.add(hex);
            }
        }
    }

    return [...colors].slice(0, 10);
});

function val(event: Event): string {
    return (event.target as HTMLInputElement).value;
}

const axes = ['x', 'y', 'w', 'h'] as const;

function geometry(key: (typeof axes)[number], currentValue?: number): Partial<Layer> | undefined {
    if (currentValue === undefined) {
        return;
    }

    if (key === 'x' || key === 'y') {
        return { [key]: currentValue };
    }

    const value: Partial<Layer> = {
        [key]: currentValue,
        [key === 'w' ? 'widthMode' : 'heightMode']: 'fixed',
    };

    if (p.layer.proportional) {
        const other = key === 'w' ? 'h' : 'w';
        const ratio = dimension(other) / Math.max(1, dimension(key));
        value[other] = Math.max(8, Math.min(9999, Math.round(currentValue * ratio)));
        value.heightMode = 'fixed';
        value.widthMode = 'fixed';
    }

    return value;
}

function dimension(key: 'w' | 'h'): number {
    return Math.round((p.rendered?.[key] ?? p.layer[key]) * 100) / 100;
}

function sizeMode(axis: 'widthMode' | 'heightMode', event: Event): void {
    const value = val(event);
    const key = axis === 'widthMode' ? 'w' : 'h';
    emit('patch', {
        [axis]: value,
        ...(value === 'fixed' ? { [key]: Math.max(8, dimension(key)) } : {}),
    });
}

const componentEditor = useTemplateRef('componentEditor');
defineExpose({ componentEditor });
</script>
<template>
  <div
    :key="layer.id"
    @keydown.enter="
      ($event.target as Element).matches('input') && ($event.target as HTMLInputElement).blur()
    "
  >
    <section v-if="!componentEditor?.activeTool">
      <div class="row">
        <InputControl
          variant="bare"
          :aria-label="$t('layerName')"
          class="grow font-medium"
          :value="layer.name"
          maxlength="60"
          @change="emit('patch', { name: val($event).trim() || layer.name })"
        />
        <ToolButton
          v-if="!rootLocked"
          variant="icon"
          :tooltip="$t('duplicateLayer')"
          @click="emit('duplicate')"
        >
          <Copy />
        </ToolButton><ToolButton
          v-if="!rootLocked"
          variant="icon"
          :tooltip="$t('deleteLayer')"
          @click="emit('remove')"
        >
          <Trash2 />
        </ToolButton>
      </div>
      <label
        v-if="!rootLocked && (layer.parent || frames.length)"
        class="prop parent-row"
      >{{ $t('parent') }}<SelectControl
        :aria-label="$t('parent')"
        :value="layer.parent || ''"
        @change="emit('parent', val($event) || null)"
      >
        <option value="">{{ $t('canvas2') }}</option>
        <option
          v-if="layer.slotName && layer.parent"
          :value="layer.parent"
        >
          {{ node(page, layer.parent)?.name }} {{ $t('dot') }} {{ layer.slotName }} {{ $t('slot2') }}
        </option>
        <option
          v-for="f in frames"
          :key="f.id"
          :value="f.id"
        >{{ f.name }}</option>
      </SelectControl></label>
      <label
        v-if="layer.kind === 'frame' && !layer.group"
        class="prop parent-row"
      >{{ $t('hTMLTag') }}
        <SelectControl
          :aria-label="$t('hTMLTag')"
          :value="layer.tag ?? 'div'"
          @change="emit('patch', { tag: val($event) as Layer['tag'] })"
        >
          <option
            v-for="tag in frameTags"
            :key="tag"
            :value="tag"
          >{{ tag }}</option>
        </SelectControl>
      </label>
      <label
        v-if="! (layer.kind === 'frame' && !layer.group) && (text)"
        class="prop parent-row"
      >{{ $t('hTMLTag') }}
        <SelectControl
          :aria-label="$t('hTMLTag')"
          :value="layer.textTag ?? 'div'"
          @change="emit('patch', { textTag: val($event) as Layer['textTag'] })"
        >
          <option
            v-for="tag in textTags"
            :key="tag"
            :value="tag"
          >{{ tag }}</option>
        </SelectControl>
      </label>
    </section>
    <MetricLinks
      v-if="!layer.source && breakpoint === 'base'"
      :layer="layer"
      :page="page"
      @bind="(key, name, value) => emit('bindMetric', key, name, value)"
    />
    <PropEditor
      v-if="layer.source"
      ref="componentEditor"
      :source="layer.source"
      :owner="layer.id"
      :responsive="!!(layer.linked || layer.viewportEditing)"
      :overrides="layer.source.vite ? page.viteTokens?.[layer.source.vite] : undefined"
      :filled-slots="
        page.nodes.filter((n) => n.parent === layer.id && n.slotName).map((n) => n.slotName!)
      "
      :shared="rootLocked"
      @preview="emit('preview', $event ? { source: $event } : undefined)"
      @reset-slot="emit('resetSlot', $event)"
      @update="emit('patch', { source: $event })"
      @browse="emit('browse')"
    />
    <section v-if="text">
      <TypeControls
        :values="textStyle(layer)"
        @edit="(key, value) => emit('patch', typePatch(key, value))"
        @preview="(key, value) => emit('preview', value ? typePatch(key, value) : undefined)"
      />
      <TextareaControl
        class="canvas-copy"
        :aria-label="$t('textContent')"
        :value="layer.text"
        @change="emit('patch', { text: val($event) })"
      />
    </section>
    <section v-if="!layer.source && !['image', 'card'].includes(layer.kind)">
      <div class="row">
        <h4 class="grow">
          {{ text ? 'Text color' : 'Fill' }}
        </h4>
        <ToolButton
          v-if="!text"
          variant="icon"
          :tooltip="layer.fill === 'transparent' ? $t('addFill') : $t('removeFill')"
          @click="
            emit('patch', {
              fill: layer.fill === 'transparent' ? 'var(--surface)' : 'transparent',
            })
          "
        >
          <Plus v-if="layer.fill === 'transparent'" /><Minus v-if="! (layer.fill === 'transparent')" />
        </ToolButton>
      </div>
      <ColorField
        v-if="text || layer.fill !== 'transparent'"
        :label="text ? 'Text color' : 'Fill'"
        input-label="Custom fill"
        :value="layer.fill"
        :tokens="tokens"
        :palette="palette"
        @edit="emit('patch', { fill: $event })"
        @preview="emit('preview', $event ? { fill: $event } : undefined)"
        @create="(name, value) => emit('createToken', 'fill', name, value)"
      />
    </section>
    <AppSection
      v-if="layer.source && !componentEditor?.activeTool"
      :layer-id="layer.id"
      :source="layer.source"
      @update="emit('patch', { source: $event })"
    />
    <section v-if="!componentEditor?.activeTool">
      <div class="row">
        <h4 class="grow">
          {{ $t(layer.source ? 'canvasPlacement' : 'layout') }}
        </h4>
        <ToolButton
          variant="icon"
          class="ratio"
          :tooltip="layer.proportional ? $t('unlinkDimensions') : $t('linkDimensions')"
          :aria-pressed="!!layer.proportional"
          @click="emit('patch', { proportional: !layer.proportional })"
        >
          <Link2 v-if="layer.proportional" /><Unlink v-if="! (layer.proportional)" />
        </ToolButton>
        <ToolButton
          variant="icon"
          :tooltip="$t('moveEarlier')"
          :disabled="siblings[0].id === layer.id"
          @click="emit('order', -1)"
        >
          <ArrowUp />
        </ToolButton>
        <ToolButton
          variant="icon"
          :tooltip="$t('moveLater')"
          :disabled="siblings.at(-1)?.id === layer.id"
          @click="emit('order', 1)"
        >
          <ArrowDown />
        </ToolButton>
      </div>
      <div
        v-if="!layer.source"
        class="row my-2"
      >
        <SelectControl
          class="grow"
          :aria-label="$t('editBreakpoint')"
          :value="breakpoint"
          @change="emit('scope', val($event) as Breakpoint | 'base')"
        >
          <option value="base">
            {{ $t('baseAllWidths') }}
          </option>
          <option value="tablet">
            {{ $t('tablet6401023Px') }}
          </option>
          <option value="mobile">
            {{ $t('mobile639Px') }}
          </option>
        </SelectControl>
        <ToolButton
          v-if="breakpoint !== 'base'"
          :disabled="!layer.responsive?.[breakpoint]"
          @click="emit('resetScope')"
        >
          {{ $t('reset') }}
        </ToolButton>
      </div>
      <div
        v-if="!layer.source && breakpoint !== 'base'"
        class="override-keys"
      >
        <span
          v-if="!localOverrides.length"
          class="muted"
        >{{ $t('inheritedFromBase') }}</span>
        <ToolButton
          v-for="key in localOverrides"
          :key="key"
          :tooltip="$t('resetNameToBase', { name: prettyKey(key) })"
          @click="emit('resetScope', key)"
        >
          {{ prettyKey(key) }} <RotateCcw />
        </ToolButton>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <MetricField
          v-for="k in axes"
          :key="k"
          :label="k.toUpperCase()"
          :min="k === 'x' || k === 'y' ? -100000 : 8"
          :max="k === 'x' || k === 'y' ? 100000 : 9999"
          :disabled="auto && (k === 'x' || k === 'y')"
          :value="
            k === 'x' || k === 'y'
              ? auto && rendered?.localPosition
                ? rendered.localPosition[k]
                : local(page, layer)[k]
              : dimension(k)
          "
          @edit="emit('patch', geometry(k, $event)!)"
          @preview="emit('preview', geometry(k, $event))"
        />
      </div>
      <div
        v-if="layer.kind === 'frame' || auto || text || inlineWidths.has(layer.id) || componentHeights.has(layer.id)"
        class="grid grid-cols-2 gap-2"
      >
        <label
          v-for="axis in ['widthMode', 'heightMode'] as const"
          :key="axis"
          class="prop"
        >{{ axis === 'widthMode' ? 'Width' : 'Height' }}
          <SelectControl
            v-option-preview="(v) => emit('preview', v ? { [axis]: v } : undefined)"
            :aria-label="axis === 'widthMode' ? $t('widthMode') : $t('heightMode')"
            :value="layer[axis] ?? 'fixed'"
            @change="sizeMode(axis, $event)"
          >
            <option value="fixed">{{ $t('fixed') }}</option>
            <option
              v-if="
                text ||
                  inlineWidths.has(layer.id) ||
                  (axis === 'heightMode' && componentHeights.has(layer.id)) ||
                  (layer.kind === 'frame' && layer.layout !== 'free')
              "
              value="hug"
            >
              {{ $t('hug') }}
            </option>
            <option
              v-if="auto || layer.kind === 'frame'"
              value="fill"
            >{{ $t('fill') }}</option>
          </SelectControl>
        </label>
      </div>
      <details
        v-if="!layer.source || auto"
        class="size-limits"
      >
        <summary>
          {{ $t('sizeLimits') }}
          <span
            v-if="constrained(layer)"
            class="muted"
          >
            {{ $t('dot') }} {{ limits.filter((k) => layer[k] != null).length }}</span>
        </summary>
        <div class="grid grid-cols-2 gap-2">
          <MetricField
            v-for="key in limits"
            :key="key"
            v-slot="{ live }"
            :label="prettyKey(key)"
            :value="limitStart(key)"
            @preview="previewMetric(key, $event)"
            @edit="emit('patch', { [key]: $event })"
          >
            <DecimalInput
              variant="bare"
              :min="0"
              :max="9999"
              :aria-label="prettyKey(key)"
              :placeholder="$t('none')"
              :value="live ?? layer[key] ?? ''"
              @change="limit(key, $event)"
              @keydown.esc.stop="
                ($event.target as HTMLInputElement).value = String(layer[key] ?? '')
              "
            />
          </MetricField>
        </div>
      </details>
      <div
        v-if="gridParent"
        class="grid grid-cols-2 gap-2"
      >
        <MetricField
          :label="$t('columnSpan')"
          short="Col span"
          :min="1"
          :max="gridParent.columns ?? 2"
          :value="Math.min(layer.columnSpan ?? 1, gridParent.columns ?? 2)"
          @preview="previewMetric('columnSpan', $event)"
          @edit="emit('patch', { columnSpan: $event })"
        />
        <MetricField
          :label="$t('rowSpan')"
          :min="1"
          :max="64"
          :value="layer.rowSpan ?? 1"
          @preview="previewMetric('rowSpan', $event)"
          @edit="emit('patch', { rowSpan: $event })"
        />
      </div>
      <template v-if="layer.kind === 'frame'">
        <SegmentedControl>
          <ToolButton
            v-for="(label, k) in {
              free: 'Free',
              row: 'Row',
              column: 'Column',
              grid: 'Grid',
            }"
            :key="k"
            :active="layer.layout === k"
            @click="emit('patch', { layout: k })"
          >
            {{ label }}
          </ToolButton>
        </SegmentedControl>
        <div
          v-if="layer.layout === 'grid'"
          class="grid grid-cols-2 gap-2"
        >
          <MetricField
            :label="$t('columns')"
            :value="layer.columns ?? 2"
            :min="1"
            :max="64"
            @preview="previewMetric('columns', $event)"
            @edit="emit('patch', { columns: $event })"
          />
          <MetricField
            :label="$t('rows')"
            :short="layer.rows ? 'Rows' : 'Auto rows'"
            :value="layer.rows ?? 0"
            :max="64"
            @preview="previewMetric('rows', $event)"
            @edit="emit('patch', { rows: $event })"
          />
          <MetricField
            :label="$t('columnGap')"
            short="Col gap"
            :value="layer.gap"
            @preview="emit('preview', columnGap($event))"
            @edit="emit('patch', columnGap($event)!)"
          />
          <MetricField
            :label="$t('rowGap')"
            :value="layer.rowGap ?? layer.gap"
            @preview="previewMetric('rowGap', $event)"
            @edit="emit('patch', { rowGap: $event })"
          />
        </div>
        <label
          v-if="layer.layout === 'row' || layer.layout === 'column'"
          class="row wrap-control"
        >
          <InputControl
            variant="bare"
            type="checkbox"
            :checked="layer.wrap"
            @change="emit('patch', { wrap: !layer.wrap })"
          />{{ $t('wrap') }}
        </label>
        <div
          v-if="layer.layout === 'row' || layer.layout === 'column'"
          class="frame-alignment"
        >
          <AlignmentGrid
            :active="activePoint"
            @place="emit('patch', points[$event])"
          />
          <label class="prop">{{ $t('alignItems') }}<SelectControl
            v-option-preview="
              (v) => emit('preview', v ? { items: v as Layer['items'] } : undefined)
            "
            :aria-label="$t('alignItems')"
            :value="layer.items ?? 'flex-start'"
            @change="emit('patch', { items: val($event) as Layer['items'] })"
          >
            <option value="flex-start">{{ $t('start') }}</option>
            <option value="center">{{ $t('center') }}</option>
            <option value="flex-end">{{ $t('end') }}</option>
            <option value="stretch">{{ $t('stretch') }}</option>
          </SelectControl></label>
          <label class="prop">{{ $t('justify') }}<SelectControl
            v-option-preview="
              (v) =>
                emit('preview', v ? { justify: v as Layer['justify'] } : undefined)
            "
            :aria-label="$t('justify')"
            :value="layer.justify ?? 'flex-start'"
            @change="emit('patch', { justify: val($event) as Layer['justify'] })"
          >
            <option value="flex-start">{{ $t('start') }}</option>
            <option value="center">{{ $t('center') }}</option>
            <option
              value="flex-end"
              data-divider
            >{{ $t('end') }}</option>
            <option value="space-between">{{ $t('between') }}</option>
            <option value="space-around">{{ $t('around') }}</option>
            <option value="space-evenly">{{ $t('evenly') }}</option>
          </SelectControl></label>
        </div>
        <template v-if="layer.layout !== 'free'">
          <MetricField
            v-if="layer.layout !== 'grid'"
            :label="$t('gap')"
            :value="layer.gap"
            @preview="previewMetric('gap', $event)"
            @edit="emit('patch', { gap: $event })"
          />
          <EdgeFields
            kind="padding"
            :layer="layer"
            @patch="emit('patch', $event)"
            @preview="emit('preview', $event)"
          />
        </template>
      </template>
    </section>
    <section v-if="!componentEditor?.activeTool">
      <h4>{{ $t(layer.source ? 'layerAppearance' : 'appearance') }}</h4>
      <EdgeFields
        v-if="layer.kind !== 'circle' && !text && !layer.source"
        kind="radius"
        :layer="layer"
        @patch="emit('patch', $event)"
        @preview="emit('preview', $event)"
      />
      <div class="alpha">
        <MetricField
          :label="$t('opacity')"
          :max="100"
          :value="layer.opacity"
          slider
          @preview="emit('preview', $event === undefined ? undefined : { opacity: $event })"
          @edit="emit('patch', { opacity: $event })"
        />
      </div>
    </section>
    <section v-if="layer.kind === 'card'">
      <h4>{{ $t('placeCardProps') }}</h4>
      <TextareaControl
        class="canvas-copy"
        :aria-label="$t('textContent')"
        :value="layer.text"
        @change="emit('patch', { text: val($event) })"
      />
      <label class="prop">{{ $t('country') }}<InputControl
        :value="layer.country"
        @change="emit('patch', { country: val($event) })"
      /></label>
    </section>
    <section v-if="layer.kind === 'image' || layer.kind === 'card'">
      <h4>{{ $t('image') }}</h4>
      <div class="grid grid-cols-3 gap-2">
        <ToolButton
          v-for="(name, k) in photos"
          :key="k"
          class="photo-choice"
          :class="{ chosen: layer.photo === k }"
          :tooltip="name"
          @click="emit('patch', { photo: k })"
        >
          <img
            :src="photoUrl(k)"
            :alt="name"
          >
        </ToolButton>
      </div>
    </section>
    <section v-if="!text && !layer.source && layer.kind !== 'card' && layer.kind !== 'image'">
      <div class="row">
        <h4 class="grow">
          {{ $t('stroke') }}
        </h4>
        <ToolButton
          variant="icon"
          :tooltip="layer.stroke ? $t('removeStroke') : $t('addStroke')"
          @click="emit('patch', { stroke: layer.stroke ? 0 : 1 })"
        >
          <Minus v-if="layer.stroke" /><Plus v-if="! (layer.stroke)" />
        </ToolButton>
      </div>
      <div
        v-if="layer.stroke"
        class="stroke-controls"
      >
        <ColorField
          :label="$t('strokeColor')"
          :value="layer.border"
          :tokens="tokens"
          :palette="palette"
          @edit="emit('patch', { border: $event })"
          @preview="emit('preview', $event ? { border: $event } : undefined)"
          @create="(name, value) => emit('createToken', 'border', name, value)"
        />
        <MetricField
          :label="$t('strokeWidth')"
          short="px"
          :max="100"
          :value="layer.stroke"
          @preview="emit('preview', $event === undefined ? undefined : { stroke: $event })"
          @edit="emit('patch', { stroke: $event })"
        />
      </div>
    </section>
  </div>
</template>
<style scoped>
.size-limits summary,
.wrap-control {
    font-size: 11px;
    cursor: pointer;
    color: var(--subtle-ui);
    padding: 4px 0;
}
.size-limits[open] summary {
    margin-bottom: 5px;
}
.size-limits span {
    white-space: nowrap;
}
.wrap-control input {
    accent-color: var(--signal);
}

.override-keys {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-bottom: 6px;
}
.override-keys button {
    background: color-mix(in srgb, var(--signal) 9%, transparent);
    color: var(--signal);
    font-size: 11px;
    padding: 2px 6px;
    min-height: 24px;
}
.override-keys button svg {
    height: 11px;
    width: 11px;
}

.alpha {
    display: grid;
    grid-template-columns: minmax(112px, 1fr) minmax(0, 1fr);
    gap: 10px;
    align-items: center;
}
.ratio[aria-pressed='true'] {
    background: var(--surface);
    color: var(--signal);
}

.stroke-controls {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 63px;
    gap: 6px;
    align-items: center;
}
</style>
