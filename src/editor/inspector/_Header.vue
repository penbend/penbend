<script setup lang="ts">
import { Code2, Ellipsis, Layers } from '@lucide/vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { type DropdownItem, DropdownMenu, ToolButton } from '../controls';
import InspectorToggle from './InspectorToggle.vue';

interface Props {
    canvasName: string;
    actions: DropdownItem[];
    building: boolean;
    busy: boolean;
    showReview: boolean;
    canExport: boolean;
    hasProjectChanges: boolean;
    react: boolean;
}

const { t } = useI18n();
const props = defineProps<Props>();
const emit = defineEmits<{
    review: [];
    export: [];
    collapse: [];
}>();

const exportTooltip = computed(() => {
    if (props.hasProjectChanges) {
        return t('reviewProjectChanges');
    }

    return props.react ? t('exportReact') : t('exportVue');
});
</script>

<template>
  <header class="row justify-between inspector-heading">
    <div class="row grow min-w-0 canvas-title">
      <Layers />
      <span
        class="truncate"
        :title="canvasName"
      >{{ canvasName }}</span>
    </div>
    <div class="row shrink-0">
      <span
        v-if="building"
        class="muted"
      >{{ $t('building') }}</span>
      <ToolButton
        v-if="showReview"
        :disabled="busy"
        @click="emit('review')"
      >
        {{ $t('reviewSelection') }}
      </ToolButton>
      <ToolButton
        variant="primary"
        :disabled="!canExport || busy"
        :tooltip="exportTooltip"
        @click="emit('export')"
      >
        <Code2 />{{ hasProjectChanges ? $t('review') : $t('exportAction') }}<span
          v-if="hasProjectChanges"
          class="draft-dot"
          aria-hidden="true"
        />
      </ToolButton>
      <DropdownMenu
        v-if="actions.length"
        :items="actions"
        :label="$t('componentActions')"
      >
        <Ellipsis />
      </DropdownMenu>
      <InspectorToggle
        open
        @click="emit('collapse')"
      />
    </div>
  </header>
</template>
<style scoped>
header.inspector-heading {
    height: auto;
    min-height: 48px;
    flex-wrap: wrap;
    padding-block: 7px;
}
.canvas-title {
    flex-basis: 74px;
}
</style>
