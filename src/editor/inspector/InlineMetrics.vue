<script setup lang="ts">
import { Link2, RotateCcw, Scan, Unlink } from '@lucide/vue';
import { computed, ref } from 'vue';

import { type ElementStyle, validStyle } from '../../core/elementStyle';
import { MetricField, SelectControl, ToolButton } from '../../ui';
import { vOptionPreview } from '../review/optionPreview';
import SpacingFields from './_SpacingFields.vue';

import type { PropValue } from '../../core/model';

const p = defineProps<{
    values: Record<string, PropValue>;
    styleValues: ElementStyle;
    container: boolean;
    stops: (property: string) => number[];
    conflict?: string;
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

function size(key: 'width' | 'height', value?: number): Changes | undefined {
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

function mode(key: 'width' | 'height', event: Event): void {
    ratio.value = undefined;
    const value = (event.target as HTMLSelectElement).value;
    emit('edit', { [key]: value || undefined });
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
        :tooltip="ratio ? 'Unlink dimensions' : 'Link dimensions'"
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
    >
      <MetricField
        :label="k === 'width' ? 'Width' : 'Height'"
        :short="k === 'width' ? 'W' : 'H'"
        :value="Math.round(pixels(k) * 100) / 100"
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
        :aria-label="'CSS ' + k"
        :value="values[k] ?? ''"
        @change="mode(k, $event)"
      >
        <option value="">
          {{ k in values ? $t('reset') : $t('fromCSS') }}
        </option>
        <option
          v-if="String(values[k]).endsWith('px')"
          :value="values[k]"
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
        :tooltip="'Reset ' + k"
        @click="emit('edit', { [k]: undefined })"
      >
        <RotateCcw />
      </ToolButton>
    </div>
    <slot v-if="conflict === 'width' || conflict === 'height'" />
    <div class="row heading">
      <h4 class="grow">
        {{ $t('spacing') }}
      </h4>
    </div>
    <div
      v-if="container"
      class="row"
    >
      <MetricField
        :label="$t('gap')"
        :value="pixels('gap')"
        :precision="2"
        :stops="stops('gap')"
        @reset="emit('edit', {gap: undefined})"
        @edit="emit('edit', { gap: $event + 'px' })"
        @preview="emit('preview', $event === undefined ? undefined : { gap: $event + 'px' })"
      />
      <ToolButton
        v-if="'gap' in values"
        variant="icon"
        :tooltip="$t('resetGap')"
        @click="emit('edit', { gap: undefined })"
      >
        <RotateCcw />
      </ToolButton>
    </div>
    <slot v-if="conflict === 'gap'" />
    <template
      v-for="group in (['margin', 'padding'] as const)"
      :key="group"
    >
      <SpacingFields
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
        :tooltip="independent ? 'Link corners' : 'Independent corners'"
        :aria-pressed="!!independent"
        @click="toggleCorners"
      >
        <Scan />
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
