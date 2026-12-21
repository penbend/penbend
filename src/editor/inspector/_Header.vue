<script setup lang="ts">
import { Code2, Ellipsis, Layers } from '@lucide/vue';
import { computed } from 'vue';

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

const props = defineProps<Props>();
const emit = defineEmits<{
    review: [];
    export: [];
    collapse: [];
}>();

const exportTooltip = computed(() => {
    if (props.hasProjectChanges) {
        return 'Review project changes';
    }

    return props.react ? 'Export React' : 'Export Vue';
});
</script>

<template>
  <header class="row justify-between">
    <div class="row min-w-0">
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
