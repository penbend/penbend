<script setup lang="ts">
import {
    AlignHorizontalJustifyCenter,
    AlignHorizontalJustifyEnd,
    AlignHorizontalJustifyStart,
    AlignVerticalJustifyCenter,
    AlignVerticalJustifyEnd,
    AlignVerticalJustifyStart,
    Copy,
    Trash2,
} from '@lucide/vue';
import { computed } from 'vue';

import { constrained, type Layer } from '../../core/model';
import { MetricField, ToolButton } from '../../ui';

const props = defineProps<{ layers: Layer[] }>();
const emit = defineEmits<{
    edit: [style: Partial<Layer>];
    preview: [style?: Partial<Layer>];
    align: [axis: 'x' | 'y', fraction: number];
    duplicate: [];
    remove: [];
}>();
const axes = ['w', 'h'] as const;
const fixed = computed(() =>
    props.layers.every(
        (layer) =>
            ! layer.source &&
            ! layer.proportional &&
            ! constrained(layer) &&
            (layer.widthMode ?? 'fixed') === 'fixed' &&
            (layer.heightMode ?? 'fixed') === 'fixed',
    ),
);
const fields = computed(() => {
    const keys = ['radius', 'opacity'] as const;

    return keys
        .filter(
            (key) =>
                key === 'opacity' ||
                props.layers.every(
                    (layer) => ! layer.source && layer.kind !== 'circle' && layer.kind !== 'text',
                ),
        )
        .map((key) => {
            const first = props.layers[0][key];
            const mixed = props.layers.some(
                (layer) => layer[key] !== first || (key === 'radius' && !! layer.corners),
            );

            return { key, first, mixed };
        });
});

function style(key: 'radius' | 'opacity', value: number): Partial<Layer> {
    return key === 'radius' ? { radius: value, corners: null } : { opacity: value };
}

const actions = [
    ['Left', 'x', 0, AlignHorizontalJustifyStart],
    ['Horizontal centers', 'x', 0.5, AlignHorizontalJustifyCenter],
    ['Right', 'x', 1, AlignHorizontalJustifyEnd],
    ['Top', 'y', 0, AlignVerticalJustifyStart],
    ['Vertical centers', 'y', 0.5, AlignVerticalJustifyCenter],
    ['Bottom', 'y', 1, AlignVerticalJustifyEnd],
] as const;
</script>
<template>
  <section class="multi-properties">
    <div class="row">
      <strong class="grow">{{ layers.length }} {{ $t('layersSelected') }}</strong>
      <ToolButton
        variant="icon"
        :tooltip="$t('duplicateSelection')"
        @click="emit('duplicate')"
      >
        <Copy />
      </ToolButton>
      <ToolButton
        variant="icon"
        :tooltip="$t('deleteSelection')"
        @click="emit('remove')"
      >
        <Trash2 />
      </ToolButton>
    </div>
    <div class="row align-tools">
      <ToolButton
        v-for="[name, axis, fraction, icon] in actions"
        :key="name"
        variant="icon"
        :tooltip="'Align ' + name.toLowerCase()"
        @click="emit('align', axis, fraction)"
      >
        <component :is="icon" />
      </ToolButton>
    </div>
  </section>
  <section
    v-if="fixed"
    class="grid grid-cols-2 gap-2"
  >
    <MetricField
      v-for="axis in axes"
      :key="axis"
      :label="axis.toUpperCase()"
      :min="8"
      :value="layers[0][axis]"
      :mixed="layers.some((layer) => layer[axis] !== layers[0][axis])"
      @preview="emit('preview', $event === undefined ? undefined : { [axis]: $event })"
      @edit="emit('edit', { [axis]: $event })"
    />
  </section>
  <section>
    <h4>{{ $t('appearance') }}</h4>
    <MetricField
      v-for="field in fields"
      :key="field.key"
      :label="$t(field.key)"
      :value="field.first"
      :mixed="field.mixed"
      :max="field.key === 'opacity' ? 100 : 9999"
      @preview="emit('preview', $event === undefined ? undefined : style(field.key, $event))"
      @edit="emit('edit', style(field.key, $event))"
    />
  </section>
</template>
<style scoped>
.align-tools {
    margin-top: 10px;
    justify-content: space-between;
}
.align-tools button {
    flex: 1;
    justify-content: center;
    background: var(--surface);
}
.align-tools button:hover {
    background: var(--active);
}
.align-tools button:nth-child(4) {
    margin-left: 8px;
}
</style>
