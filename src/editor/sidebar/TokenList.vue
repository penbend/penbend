<script setup lang="ts">
import { CornerDownRight, MoveHorizontal, Square, Type } from '@lucide/vue';
import { computed, ref, shallowRef } from 'vue';

import { Popover, ToolButton } from '../controls';
import { type ThemeRow, tokenGroup } from './themeTokens';

const props = defineProps<{ rows: ThemeRow[] }>();
const open = ref(false);
const anchor = shallowRef<HTMLElement>();
const selected = ref('');
const active = computed(() => props.rows.find((row) => row.name === selected.value));
const groups = computed(() => {
    const categories = new Map<string, ThemeRow[]>();

    for (const row of props.rows) {
        const key = tokenGroup(row);
        const entries = categories.get(key) ?? [];
        entries.push(row);
        categories.set(key, entries);
    }

    return categories;
});

function show(event: MouseEvent, row: ThemeRow): void {
    selected.value = row.name;
    anchor.value = event.currentTarget as HTMLElement;
    open.value = true;
}

function icon(group: string): typeof Type {
    if (group === 'radius') {
        return CornerDownRight;
    }

    if (group === 'tokenShadows') {
        return Square;
    }

    return group === 'spacing' ? MoveHorizontal : Type;
}
</script>
<template>
  <details
    v-for="[group, items] in groups"
    :key="group"
    open
    class="category"
  >
    <summary>{{ $t(group) }}<span class="muted float-right font-normal">{{ items.length }}</span></summary>
    <ToolButton
      v-for="row in items"
      :key="row.name"
      variant="item"
      :aria-label="row.name"
      :tooltip="row.name"
      :class="{ changed: row.changed }"
      @click="show($event, row)"
    >
      <span
        v-if="row.color"
        class="swatch"
        :style="{ backgroundColor: row.value }"
      />
      <component
        :is="icon(group)"
        v-if="!row.color"
        class="muted"
      />
      <span class="grow truncate text-left">{{ row.name.replace(/^--/, '') }}</span>
      <span
        v-if="!row.color"
        class="muted truncate max-w-20 text-right"
      >{{ row.value }}</span>
    </ToolButton>
  </details>
  <Popover
    v-if="active"
    v-model="open"
    :anchor="anchor"
    placement="side"
    class="token-editor"
    :aria-label="active.name"
  >
    <template v-if="open">
      <h4
        class="truncate"
        :data-tooltip="active.name"
      >
        {{ active.name }}
      </h4>
      <slot :row="active" />
    </template>
  </Popover>
</template>
<style scoped>
.category {
    border-top: 1px solid var(--divider);
    padding: 5px 4px;
}
summary {
    cursor: pointer;
    padding: 7px 4px;
    font-weight: 550;
}
.changed {
    color: var(--signal);
}
.swatch {
    width: 15px;
    height: 15px;
    border-radius: 4px;
    box-shadow: inset 0 0 0 1px var(--divider);
    flex-shrink: 0;
}
.token-editor:popover-open {
    display: grid;
    gap: 8px;
    width: 240px;
}
</style>
