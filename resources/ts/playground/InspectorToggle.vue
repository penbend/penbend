<script setup lang="ts">
import { PanelRight } from '@lucide/vue';

import { ToolButton } from '../design-system';

defineProps<{ open?: boolean }>();
</script>
<template>
  <ToolButton
    variant="icon"
    :class="{ 'open-inspector': !open }"
    :aria-expanded="open"
    :tooltip="open ? $t('collapseInspector') : $t('openInspector')"
  >
    <PanelRight />
  </ToolButton>
</template>
<style scoped>
.open-inspector {
    position: absolute;
    top: 8px;
    right: 10px;
    z-index: 3;
    background: var(--chrome, var(--panel));
    color: var(--icon-ui, currentColor);
    box-shadow: 0 0 0 1px var(--divider, var(--edge));
}
.open-inspector:hover {
    background: var(--surface, var(--panel));
}
.open-inspector svg {
    width: 15px;
    height: 15px;
    stroke-width: 1.65;
}
</style>
