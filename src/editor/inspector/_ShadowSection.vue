<script setup lang="ts">
import { Grip, SlidersVertical, SquareSquare } from '@lucide/vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { hiddenKey } from '../../core/elementStyle';
import { readShadows, type Shadow, writeShadows } from '../../core/paint';
import {
    ColorField,
    type DropdownItem,
    DropdownMenu,
    MetricField,
    PanelSection,
    TokenButton,
} from '../controls';
import PaintActions from './_PaintActions.vue';
import { type Part, readParts, replacePart, type Styles, writeParts } from './appearance';
import { type StyleEmits, useStyleFields } from './useStyleFields';

import type { StyleChanges } from './styleEdits';

const props = defineProps<{
    // CSS keeps the inner and the outer shadows in one property.
    inset: boolean;
    values: Styles;
    changed: boolean;
    tokens: Record<string, string>;
    palette?: string[];
    project?: boolean;
}>();
const emit = defineEmits<StyleEmits>();
const fields = useStyleFields(emit);
const { t } = useI18n();

const key = 'box-shadow';
const lengths = ['x', 'y', 'blur', 'spread'] as const;
const sizes = {
    shadowSmall: [0, 1, 3, 0.1],
    shadowMedium: [0, 4, 12, 0.15],
    shadowLarge: [0, 12, 32, 0.2],
};
const all = computed(() => readParts(props.values, key, readShadows));
const shown = computed(() => all.value?.filter((part) => part.item.inset === props.inset) ?? []);
const label = computed(() => t(props.inset ? 'innerShadow' : 'shadow'));

function preset(name: keyof typeof sizes): Shadow {
    const [x, y, blur, opacity] = sizes[name];
    const alpha = Math.round(opacity * 255)
        .toString(16)
        .padStart(2, '0');

    return { inset: props.inset, x, y, blur, spread: 0, color: '#000000' + alpha };
}

const presets = computed<DropdownItem[]>(() =>
    (Object.keys(sizes) as (keyof typeof sizes)[]).map((name) => {
        const item = preset(name);
        const [current, other] = shown.value;

        return {
            label: t(name),
            checked: ! other && writeShadows([current?.item]) === writeShadows([item]),
            action: () =>
                save([
                    ...(all.value ?? []).filter((part) => part.item.inset),
                    { item, hidden: false },
                ]),
        };
    }),
);

function save(parts: Part<Shadow>[]): void {
    emit('edit', writeParts(key, parts, writeShadows));
}

function change(part: Part<Shadow>, changes: Partial<Shadow>): StyleChanges {
    const next = { ...part, item: { ...part.item, ...changes } };

    return writeParts(key, replacePart(all.value!, part, next), writeShadows);
}

function add(): void {
    save([...all.value!, { item: preset('shadowSmall'), hidden: false }]);
}
</script>

<template>
  <PanelSection
    v-if="all || !inset"
    :label="label"
    :empty="!!all && !shown.length"
    :addable="!!all"
    :changed="changed && (shown.length > 0 || !inset)"
    @add="add"
    @reset="emit('edit', { [key]: undefined, [hiddenKey(key)]: undefined })"
  >
    <template
      v-if="!inset"
      #actions
    >
      <DropdownMenu
        :label="$t('shadowSize')"
        :items="presets"
      >
        <SlidersVertical />
      </DropdownMenu>
    </template>
    <template
      v-if="!inset"
      #tokens
    >
      <TokenButton
        :label="label"
        property="box-shadow"
      />
    </template>
    <div
      v-if="!all"
      class="row"
    >
      <span class="muted grow truncate">{{ $t('custom') }}</span>
      <PaintActions
        :name="label.toLowerCase()"
        :hidden="false"
        @toggle="emit('edit', { [key]: 'none', [hiddenKey(key)]: values[key] })"
        @remove="emit('edit', { [key]: 'none', [hiddenKey(key)]: undefined })"
      />
    </div>
    <div
      v-for="(part, index) in shown"
      :key="index"
      class="paint-part"
    >
      <div class="row">
        <div class="joined">
          <MetricField
            v-for="length in lengths"
            :key="length"
            :label="label + ' ' + length"
            :min="length === 'blur' ? 0 : -999"
            :max="999"
            :precision="2"
            :value="part.item[length]"
            v-on="fields.number((value) => change(part, { [length]: value }))"
          >
            <template #label>
              <Grip v-if="length === 'blur'" /><SquareSquare v-if="length === 'spread'" />
              <template v-if="length === 'x' || length === 'y'">
                {{ length.toUpperCase() }}
              </template>
            </template>
          </MetricField>
        </div>
        <PaintActions
          :name="label.toLowerCase()"
          :hidden="part.hidden"
          @toggle="save(replacePart(all!, part, { ...part, hidden: !part.hidden }))"
          @remove="save(replacePart(all!, part))"
        />
      </div>
      <ColorField
        :label="$t(inset ? 'innerShadowColor' : 'shadowColor')"
        :project="project"
        :value="part.item.color"
        :tokens="tokens"
        :palette="palette"
        v-on="fields.color((color) => change(part, { color }))"
      />
    </div>
    <slot />
  </PanelSection>
</template>
