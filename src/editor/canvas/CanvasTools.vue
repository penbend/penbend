<script setup lang="ts">
import { ChevronRight, Diamond, Layers } from '@lucide/vue';

import { ToolButton } from '../controls';

import type { SelectionTarget } from '../../core/layerSelection';

defineProps<{
    path: (SelectionTarget & { name: string; component: boolean })[];
}>();
const emit = defineEmits<{ pick: [id: string, child: string] }>();
</script>
<template>
  <nav
    v-if="path.length > 1"
    class="trail float"
    :aria-label="$t('selectionPath')"
    @pointerdown.stop
    @dblclick.stop
    @contextmenu.stop
    @wheel.stop
  >
    <template
      v-for="(item, i) in path"
      :key="item.layer + '/' + item.child"
    >
      <ChevronRight v-if="i" />
      <ToolButton
        :aria-current="i === path.length - 1 ? 'true' : undefined"
        :tooltip="item.name"
        @click="emit('pick', item.layer, item.child)"
      >
        <Diamond v-if="item.component" />
        <Layers v-if="!item.component && i === 0" />
        <span class="truncate">{{ item.name }}</span>
      </ToolButton>
    </template>
  </nav>
</template>
<style scoped>
.trail {
    display: flex;
    align-items: center;
    z-index: 5;
    white-space: nowrap;
    bottom: 59px;
    gap: 2px;
    max-width: min(76%, 580px);
}
.trail button {
    display: flex;
    align-items: center;
    gap: 5px;
    max-width: 144px;
    min-width: 0;
    padding: 0 6px;
    color: var(--subtle-ui);
}
.trail button[aria-current] {
    color: var(--ink-ui);
    font-weight: 550;
}
.trail svg {
    flex: none;
    color: var(--subtle-ui);
}
.trail > svg {
    width: 12px;
}
</style>
