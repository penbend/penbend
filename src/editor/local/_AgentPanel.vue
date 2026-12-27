<script setup lang="ts">
import { Bot } from '@lucide/vue';

import { Button, RailPanel } from '../controls';
import CopyLine from './_CopyLine.vue';

defineProps<{ isSaved: boolean }>();
const emit = defineEmits<{ save: [] }>();
const address = location.origin + '/mcp';
const command = 'claude mcp add --scope user --transport http penbend ' + address;
</script>
<template>
  <RailPanel
    :label="$t('connectAgent')"
    :icon="Bot"
  >
    <p>{{ $t('localAgentHelp') }}</p>
    <CopyLine
      :text="command"
      :label="$t('copyCommand')"
    />
    <p>{{ $t('localAgentAddress') }} {{ $t('localAgentRunning') }}</p>
    <CopyLine
      :text="address"
      :label="$t('copyAddress')"
    />
    <template v-if="!isSaved">
      <p>{{ $t('localAgentSave') }}</p>
      <Button
        size="sm"
        @click="emit('save')"
      >
        {{ $t('localSave') }}
      </Button>
    </template>
  </RailPanel>
</template>
