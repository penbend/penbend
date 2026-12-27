<script setup lang="ts">
import { Droplet, Eye, EyeOff, Grid2x2, Maximize, Radius } from '@lucide/vue';
import { computed, ref } from 'vue';

import { blendModes, outlineKeys, validStyle } from '../../core/elementStyle';
import { MetricField, PanelSection, SelectControl, ToolButton } from '../controls';
import { vOptionPreview } from '../review/optionPreview';
import FillSection from './_FillSection.vue';
import FilterSection from './_FilterSection.vue';
import LineSection from './_LineSection.vue';
import ShadowSection from './_ShadowSection.vue';
import { readWidths, type Styles } from './appearance';
import { type StyleEmits, useStyleFields } from './useStyleFields';

// The look of a layer. A canvas layer and an element of a page use the same fields, because both
// give their styles as CSS.
const props = defineProps<{
    values: Styles;
    // The styles that the design changed. A canvas layer has no code to go back to.
    changed?: object;
    tokens: Record<string, string>;
    palette?: string[];
    project?: boolean;
    // The layer can have round corners.
    rounded?: boolean;
    // The name of the fill, if the layer has one.
    fill?: string;
    // A component draws its own look. The canvas can only blend it.
    blendOnly?: boolean;
    // The style that a class or a rule in the code controls.
    conflict?: string;
}>();
const emit = defineEmits<StyleEmits>();
const fields = useStyleFields(emit);

const split = ref(false);
const cornerNames = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'];
const radius = computed(() => props.values['border-radius'] || '0px');
const corners = computed(() =>
    validStyle('border-radius', radius.value) ? readWidths(radius.value) : undefined,
);
const independent = computed(() => {
    return !! corners.value && (split.value || new Set(corners.value).size > 1);
});
const opacity = computed(() => Math.round(Number(props.values.opacity ?? 1) * 100));
const blend = computed(() => props.values['mix-blend-mode'] ?? 'normal');
const hidden = computed(() => props.values.visibility === 'hidden');
const colors = computed(() => ({
    values: props.values,
    tokens: props.tokens,
    palette: props.palette,
    project: props.project,
}));

const listeners = {
    edit: (changes: StyleEmits['edit'][0]) => emit('edit', changes),
    preview: (changes?: StyleEmits['edit'][0]) => emit('preview', changes),
    create: (...values: StyleEmits['create']) => emit('create', ...values),
};

function isChanged(...keys: string[]): boolean {
    return keys.some(
        (key) => key in (props.changed ?? {}) || 'off:' + key in (props.changed ?? {}),
    );
}

function reset(...keys: string[]): void {
    emit('edit', Object.fromEntries(keys.map((key) => [key, undefined])));
}

function corner(index: number, value: number): string {
    return corners.value!.map((current, at) => (at === index ? value : current) + 'px').join(' ');
}

function toggleCorners(): void {
    if (independent.value) {
        emit('edit', { 'border-radius': corners.value![0] + 'px' });
        split.value = false;
    } else {
        split.value = true;
    }
}
</script>

<template>
  <PanelSection
    v-if="rounded"
    :label="$t('radius')"
    :changed="isChanged('border-radius')"
    @reset="reset('border-radius')"
  >
    <template #actions>
      <ToolButton
        v-if="corners"
        variant="icon"
        :tooltip="$t(independent ? 'linkCorners' : 'independentCorners')"
        :aria-pressed="independent"
        @click="toggleCorners"
      >
        <Maximize />
      </ToolButton>
    </template>
    <div
      v-if="!independent"
      class="with-slider"
    >
      <MetricField
        :label="$t('radius')"
        property="border-radius"
        :slider="100"
        :precision="2"
        :empty="!corners"
        :placeholder="radius.includes('e+') ? $t('full') : radius"
        :value="corners?.[0] ?? 0"
        v-on="fields.number((value) => ({ 'border-radius': value + 'px' }))"
      >
        <template #label>
          <Radius />
        </template>
      </MetricField>
    </div>
    <div
      v-if="independent"
      class="pair"
    >
      <MetricField
        v-for="index in [0, 1, 3, 2]"
        :key="index"
        :label="$t('cornerRadiusOf.' + cornerNames[index])"
        :short="$t('cornerNames.' + cornerNames[index])"
        :precision="2"
        :value="corners![index]"
        v-on="fields.number((value) => ({ 'border-radius': corner(index, value) }))"
      />
    </div>
    <slot v-if="conflict === 'border-radius'" />
  </PanelSection>
  <PanelSection
    :label="$t('blending')"
    :changed="isChanged('opacity', 'mix-blend-mode', 'visibility')"
    @reset="reset('opacity', 'mix-blend-mode', 'visibility')"
  >
    <template #actions>
      <ToolButton
        variant="icon"
        :tooltip="$t(hidden ? 'showLayer' : 'hideLayer')"
        @click="emit('edit', { visibility: hidden ? 'visible' : 'hidden' })"
      >
        <EyeOff v-if="hidden" /><Eye v-if="!hidden" />
      </ToolButton>
    </template>
    <div class="pair">
      <MetricField
        :label="$t('opacity')"
        property="opacity"
        :max="100"
        unit="%"
        :value="opacity"
        v-on="fields.number((value) => ({ opacity: String(value / 100) }))"
      >
        <template #label>
          <Grid2x2 />
        </template>
      </MetricField>
      <label class="with-icon">
        <Droplet />
        <SelectControl
          v-option-preview="(value) => emit('preview', value ? { 'mix-blend-mode': value } : undefined)"
          :aria-label="$t('blendMode')"
          :value="blend"
          @change="emit('edit', { 'mix-blend-mode': ($event.target as HTMLSelectElement).value })"
        >
          <option
            v-for="name in blendModes"
            :key="name"
            :value="name"
          >
            {{ $t('blendNames.' + name) }}
          </option>
        </SelectControl>
      </label>
    </div>
    <slot v-if="conflict === 'opacity' || conflict === 'mix-blend-mode' || conflict === 'visibility'" />
  </PanelSection>
  <slot name="image" />
  <template v-if="!blendOnly">
    <FillSection
      v-if="fill"
      v-bind="colors"
      :label="fill"
      :changed="isChanged('background-color', 'background-image')"
      v-on="listeners"
    >
      <slot v-if="conflict?.startsWith('background')" />
    </FillSection>
    <LineSection
      v-for="kind in ['outline', 'border'] as const"
      :key="kind"
      v-bind="colors"
      :kind="kind"
      :changed="kind === 'outline' ? isChanged(...outlineKeys) : isChanged('border-width', 'border-style', 'border-color')"
      v-on="listeners"
    >
      <slot v-if="conflict?.startsWith(kind + '-') && conflict !== 'border-radius'" />
    </LineSection>
    <ShadowSection
      v-for="inset in [false, true]"
      :key="String(inset)"
      v-bind="colors"
      :inset="inset"
      :changed="isChanged('box-shadow')"
      v-on="listeners"
    >
      <slot v-if="conflict === 'box-shadow' && !inset" />
    </ShadowSection>
    <FilterSection
      :values="values"
      :changed="isChanged('filter')"
      v-on="listeners"
    >
      <slot v-if="conflict === 'filter'" />
    </FilterSection>
  </template>
</template>
