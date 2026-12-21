<script setup lang="ts">
import { ArrowLeft, ChevronDown, FolderOpen, PanelLeft } from '@lucide/vue';
import { computed, inject } from 'vue';
import { useI18n } from 'vue-i18n';

import { type DropdownItem, DropdownMenu, ToolButton, Wordmark } from '../controls';
import { fileKey } from '../host';

const props = defineProps<{ actions?: DropdownItem[] }>();
const emit = defineEmits<{ collapse: []; library: [] }>();
const managedFile = inject(fileKey, null);
const { t } = useI18n();
const items = computed(() => {
    const back: DropdownItem = {
        label: t('backToFiles'),
        icon: ArrowLeft,
        action: () => (managedFile ? managedFile.leave() : location.assign('/')),
    };

    if (! props.actions) {
        return [back];
    }

    return [
        back,
        ...(managedFile?.actions?.() ?? []),
        {
            label: t('projectLibrary'),
            icon: FolderOpen,
            separator: true,
            action: () => emit('library'),
        },
        ...props.actions,
    ];
});
</script>

<template>
  <header class="row justify-between">
    <DropdownMenu
      :label="$t('projectMenu')"
      :items="items"
      placement="bottom-start"
    >
      <Wordmark
        :icon-only="!!managedFile"
        :class="managedFile ? 'text-[17px]' : 'text-[21px]'"
      />
      <ChevronDown class="menu-chevron" />
    </DropdownMenu>
    <ToolButton
      v-if="managedFile"
      class="file-return"
      :tooltip="$t('backToFiles')"
      @click="managedFile.leave"
    >
      <b class="truncate">{{ managedFile.file.name }}</b><small class="muted">{{ managedFile.status.value }}</small>
    </ToolButton>
    <ToolButton
      variant="icon"
      :tooltip="$t('collapsePanel')"
      @click="emit('collapse')"
    >
      <PanelLeft />
    </ToolButton>
  </header>
</template>

<style scoped>
header :deep(button[aria-haspopup="menu"]) {
    margin-left: -6px;
    gap: 4px;
}
header .menu-chevron {
    width: 12px;
    height: 12px;
    color: var(--subtle-ui);
}
.file-return {
    min-width: 0;
    flex: 1;
    justify-content: flex-start;
    gap: 8px;
}
.file-return small {
    margin-left: auto;
}
</style>
