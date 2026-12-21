<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue';

import { ToolButton } from '../controls';

defineProps<{
    property: string;
    requested?: string;
    applied?: string;
    canOverride?: boolean;
}>();
const emit = defineEmits<{ apply: []; dismiss: [] }>();

function dismiss(event: KeyboardEvent): void {
    if (event.key === 'Escape' && ! event.defaultPrevented) {
        event.preventDefault();
        event.stopPropagation();
        emit('dismiss');
    }
}

onMounted(() => window.addEventListener('keydown', dismiss, true));
onUnmounted(() => window.removeEventListener('keydown', dismiss, true));
</script>
<template>
  <div
    class="cascade-note pending"
    role="status"
  >
    <strong v-if="requested && applied">{{ applied }} {{ $t('arrowRight') }} {{ requested }}</strong>
    {{ $t(canOverride ? 'styleConflict' : 'styleProtected', { property }) }}
    <div class="row">
      <ToolButton
        v-if="canOverride"
        @click="emit('apply')"
      >
        {{ $t('useInlineCSS') }}
      </ToolButton>
      <ToolButton @click="emit('dismiss')">
        {{ $t('cancelChange') }}
      </ToolButton>
    </div>
  </div>
</template>
<style scoped>
button {
    color: var(--signal);
}
</style>
