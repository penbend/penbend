<script setup lang="ts">
import { Plus, RotateCcw } from '@lucide/vue';

import ToolButton from './ToolButton.vue';

// One group of settings. Without a value, it is only a quiet heading with a button to add one.
defineProps<{
    label: string;
    // The name of one item, if the label is the name of the list.
    item?: string;
    empty?: boolean;
    addable?: boolean;
    changed?: boolean;
}>();
const emit = defineEmits<{ add: []; reset: [] }>();
</script>

<template>
  <section
    :class="{ empty }"
    class="panel-section"
  >
    <div class="row">
      <h4 class="grow truncate">
        {{ label }}
      </h4>
      <ToolButton
        v-if="changed"
        :tooltip="$t('resetName', { name: label.toLowerCase() })"
        variant="icon"
        @click="emit('reset')"
      >
        <RotateCcw />
      </ToolButton>
      <slot
        v-if="!empty"
        name="actions"
      />
      <slot name="tokens" />
      <ToolButton
        v-if="empty || addable"
        :tooltip="$t('addName', { name: (item ?? label).toLowerCase() })"
        variant="icon"
        @click="emit('add')"
      >
        <Plus />
      </ToolButton>
    </div>
    <slot v-if="!empty" />
  </section>
</template>

<style scoped>
.panel-section h4 {
    line-height: 24px;
}
.empty h4 {
    color: var(--subtle-ui);
    font-weight: normal;
}
.panel-section button {
    color: var(--icon-ui);
}
</style>
