<script setup lang="ts">
import { computed } from 'vue';

import { compatible, keys, type MetricKey, metrics } from '../../core/metrics';
import { SelectControl } from '../controls';
import { previewFor } from '../preview/session';

import type { Layer, Page } from '../../core/model';

const p = defineProps<{ page: Page; layer: Layer }>();
const emit = defineEmits<{ bind: [key: MetricKey, name: string, value?: number] }>();
const available = computed(() => {
    const values = { ...p.page.metrics };

    // Project tokens enter the canvas as local values. Keep project files read-only.
    for (const layer of p.page.nodes) {
        const instance = layer.source;

        if (! instance?.vite) {
            continue;
        }

        for (const [name, token] of Object.entries(previewFor(instance)?.theme?.design ?? {})) {
            const value = p.page.viteTokens?.[instance.vite]?.[name] ?? token.value;
            const match = /^(\d+(?:\.\d+)?)(px|rem)$/.exec(value);

            if (! match) {
                continue;
            }

            const size = Number(match[1]) * (match[2] === 'rem' ? 16 : 1);

            if (size <= 9999) {
                values[name.slice(2)] ??= size;
            }
        }
    }

    return values;
});
const rows = computed(() =>
    keys.flatMap((key) => {
        const currentLayer = p.layer;

        if (key === 'padding' || key === 'gap') {
            if (
                currentLayer.kind !== 'frame' ||
                currentLayer.layout === 'free' ||
                (key === 'padding' && currentLayer.insets)
            ) {
                return [];
            }
        } else if (key === 'radius') {
            if (
                currentLayer.kind === 'text' ||
                currentLayer.kind === 'circle' ||
                currentLayer.corners
            ) {
                return [];
            }
        } else if (currentLayer.kind !== 'text') {
            return [];
        }

        const options = Object.keys(available.value)
            .filter((currentKey) => compatible(key, currentKey))
            .sort((first, second) => available.value[first] - available.value[second]);

        return options.length ? [{ key, options }] : [];
    }),
);

function choose(key: MetricKey, event: Event): void {
    const name = (event.target as HTMLSelectElement).value;
    emit('bind', key, name, available.value[name]);
}
</script>
<template>
  <details
    v-if="rows.length"
    class="metric-links"
  >
    <summary>
      {{ $t('designTokens') }}
      <small>{{ rows.filter((r) => layer.metricLinks?.[r.key]).length || '' }}</small>
    </summary>
    <label
      v-for="{ key, options } in rows"
      :key="key"
      class="prop"
    >{{ metrics[key] }}
      <SelectControl
        :aria-label="metrics[key] + ' token'"
        :value="layer.metricLinks?.[key] ?? ''"
        @change="choose(key, $event)"
      >
        <option value="">{{ $t('custom') }}</option>
        <option
          v-for="name in options"
          :key="name"
          :value="name"
        >
          {{ name }} {{ $t('dot') }} {{ available[name] }}{{ $t('px') }}
        </option>
      </SelectControl>
    </label>
  </details>
</template>
<style scoped>
.metric-links {
    padding: 10px 12px;
    border-bottom: 1px solid var(--edge);
}
summary {
    font-weight: 600;
    cursor: pointer;
}
small {
    float: right;
    color: var(--muted);
}
.prop {
    display: block;
    margin-top: 8px;
}
select {
    display: block;
    width: 100%;
    margin-top: 4px;
}
</style>
