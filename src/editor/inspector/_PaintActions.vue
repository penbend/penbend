<script setup lang="ts">
import { Eye, EyeOff, Minus } from '@lucide/vue';

import { ToolButton } from '../controls';

// Without a function to remove, the row only has the eye.
defineProps<{ name: string; hidden: boolean; fixed?: boolean }>();
const emit = defineEmits<{ toggle: []; remove: [] }>();
</script>

<template>
  <ToolButton
    variant="icon"
    :tooltip="$t(hidden ? 'showNamedLayer' : 'hideNamedLayer', { name })"
    @click="emit('toggle')"
  >
    <EyeOff v-if="hidden" /><Eye v-if="!hidden" />
  </ToolButton>
  <ToolButton
    v-if="!fixed"
    variant="icon"
    :tooltip="$t('removeName', { name })"
    @click="emit('remove')"
  >
    <Minus />
  </ToolButton>
</template>
