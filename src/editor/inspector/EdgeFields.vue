<script setup lang="ts">
import { Radius, SquareDashed } from '@lucide/vue';

import { MetricField, ToolButton } from '../controls';

import type { Layer, Quad } from '../../core/model';

const p = defineProps<{ layer: Layer; kind: 'padding' | 'radius' }>();
const emit = defineEmits<{ patch: [value: Partial<Layer>]; preview: [value?: Partial<Layer>] }>();
const key = p.kind === 'padding' ? 'insets' : 'corners';
const label = p.kind === 'padding' ? 'Padding' : 'Radius';
const titles =
    p.kind === 'padding'
        ? ['Top', 'Right', 'Bottom', 'Left']
        : ['Top left', 'Top right', 'Bottom right', 'Bottom left'];

function toggle(): void {
    const values = p.layer[key];
    const value = p.layer[p.kind];
    emit(
        'patch',
        values ? { [key]: null, [p.kind]: values[0] } : { [key]: [value, value, value, value] },
    );
}

function value(amount?: number, index?: number): Partial<Layer> | undefined {
    if (amount === undefined) {
        return;
    }

    if (index === undefined) {
        return { [p.kind]: amount };
    }

    const values = [...p.layer[key]!] as Quad;
    values[index] = amount;

    return { [key]: values };
}
</script>
<template>
  <div class="edges">
    <div class="row">
      <MetricField
        v-if="!layer[key]"
        :label="label"
        :property="kind === 'padding' ? kind : 'border-radius'"
        :value="layer[kind]"
        @preview="emit('preview', value($event))"
        @edit="emit('patch', value($event)!)"
      />
      <h4
        v-if="! (!layer[key])"
        class="grow"
      >
        {{ label }}
      </h4>
      <ToolButton
        v-if="layer.kind !== 'card'"
        variant="icon"
        :tooltip="
          (layer[key] ? 'Link ' : 'Independent ') +
            (kind === 'padding' ? 'padding' : 'corners')
        "
        :aria-pressed="!!layer[key]"
        @click="toggle"
      >
        <Radius v-if="kind === 'radius'" /><SquareDashed v-if="! (kind === 'radius')" />
      </ToolButton>
    </div>
    <div
      v-if="layer[key]"
      class="grid grid-cols-2 gap-2"
    >
      <MetricField
        v-for="i in kind === 'padding' ? [0, 1, 2, 3] : [0, 1, 3, 2]"
        :key="i"
        :label="titles[i] + ' ' + kind"
        :short="titles[i]"
        :value="layer[key]![i]"
        @preview="emit('preview', value($event, i))"
        @edit="emit('patch', value($event, i)!)"
      />
    </div>
  </div>
</template>
<style scoped>
.edges {
    display: grid;
    gap: 6px;
    min-width: 0;
}
.edges button {
    flex: none;
    padding: 0;
    width: 24px;
    color: var(--subtle-ui);
}
.edges button[aria-pressed='true'] {
    color: var(--signal);
    background: var(--surface);
}
</style>
