<script setup lang="ts">
import { computed } from 'vue';

import { computedColor, hiddenKey } from '../../core/elementStyle';
import { type Gradient, readGradient, writeGradient } from '../../core/paint';
import { ColorField, PanelSection, SegmentedControl, ToolButton } from '../controls';
import GradientFields from './_GradientFields.vue';
import PaintActions from './_PaintActions.vue';
import { isOff, type Styles, toggleStyle } from './appearance';
import { type StyleEmits, useStyleFields } from './useStyleFields';

import type { StyleChanges } from './styleEdits';

const props = defineProps<{
    label: string;
    values: Styles;
    changed: boolean;
    tokens: Record<string, string>;
    palette?: string[];
    project?: boolean;
}>();
const emit = defineEmits<StyleEmits>();
const fields = useStyleFields(emit);

// A color is below the gradient or the picture of the same layer.
const colorKey = 'background-color';
const imageKey = 'background-image';
const hidden = computed(() => isOff(props.values, colorKey) || isOff(props.values, imageKey));
const color = computed(() => read(colorKey) ?? 'transparent');
const image = computed(() => read(imageKey) ?? 'none');
const gradient = computed(() => readGradient(image.value));
const solid = computed(() => image.value === 'none');
const empty = computed(() => solid.value && computedColor(color.value) === 'transparent');

function place(key: string): string {
    return isOff(props.values, key) ? hiddenKey(key) : key;
}

function read(key: string): string | undefined {
    return props.values[place(key)];
}

function add(): void {
    const surface = ! props.project && '--surface' in props.tokens;
    emit('edit', { [colorKey]: surface ? 'var(--surface)' : '#dddddd' });
}

function remove(): StyleChanges {
    return {
        ...(computedColor(color.value) === 'transparent' ? {} : { [colorKey]: 'transparent' }),
        ...(solid.value ? {} : { [imageKey]: 'none' }),
        [hiddenKey(colorKey)]: undefined,
        [hiddenKey(imageKey)]: undefined,
    };
}

function toggle(): void {
    const { values } = props;
    const hasColor =
        isOff(values, colorKey) || (! hidden.value && computedColor(color.value) !== 'transparent');
    const hasImage = isOff(values, imageKey) || (! hidden.value && ! solid.value);
    emit('edit', {
        ...(hasColor ? toggleStyle(values, colorKey, 'transparent') : {}),
        ...(hasImage ? toggleStyle(values, imageKey, 'none') : {}),
    });
}

function useColor(): void {
    emit('edit', {
        ...remove(),
        [colorKey]: gradient.value?.stops[0].color ?? '#dddddd',
    });
}

function useGradient(): void {
    const stops = [
        { color: color.value, at: 0 },
        { color: '#ffffff', at: 100 },
    ];
    emit('edit', {
        ...remove(),
        [imageKey]: writeGradient({ kind: 'linear', angle: 180, stops }),
    });
}

function paint(next: Gradient): StyleChanges {
    return { [place(imageKey)]: writeGradient(next) };
}
</script>

<template>
  <PanelSection
    :label="label"
    :empty="empty"
    :changed="changed"
    @add="add"
    @reset="emit('edit', { ...remove(), [colorKey]: undefined, [imageKey]: undefined })"
  >
    <div class="row">
      <SegmentedControl class="kinds">
        <ToolButton
          :active="solid"
          :tooltip="$t('solidColor')"
          :aria-label="$t('solidColor')"
          @click="!solid && useColor()"
        >
          <i class="solid" />
        </ToolButton>
        <ToolButton
          :active="!!gradient"
          :tooltip="$t('gradient')"
          :aria-label="$t('gradient')"
          @click="solid && useGradient()"
        >
          <i class="blend" />
        </ToolButton>
      </SegmentedControl>
      <span class="grow" />
      <PaintActions
        :name="label.toLowerCase()"
        :hidden="hidden"
        @toggle="toggle"
        @remove="emit('edit', remove())"
      />
    </div>
    <span
      v-if="!solid && !gradient"
      class="muted"
    >{{ $t('customFill') }}</span>
    <GradientFields
      v-if="gradient"
      :gradient="gradient"
      :project="project"
      :tokens="tokens"
      :palette="palette"
      @edit="emit('edit', paint($event))"
      @preview="emit('preview', $event && paint($event))"
      @create="(name, value, next) => emit('create', name, value, paint(next))"
    />
    <ColorField
      v-if="solid"
      :label="label"
      :input-label="project ? undefined : 'Custom fill'"
      :project="project"
      :value="color"
      :tokens="tokens"
      :palette="palette"
      v-on="fields.color((value) => ({ [place(colorKey)]: value }))"
    />
    <slot />
  </PanelSection>
</template>

<style scoped>
.kinds button {
    flex: 0 0 31px;
}
.kinds i {
    width: 16px;
    height: 12px;
    border-radius: 2.5px;
    box-shadow: inset 0 0 0 1px currentColor;
}
.solid {
    background: color-mix(in srgb, currentColor 35%, transparent);
}
.blend {
    background: linear-gradient(135deg, currentColor, transparent);
}
</style>
