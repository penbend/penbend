<script setup lang="ts">
import { ToolButton } from '../controls';

const offset = defineModel<number>({ required: true });
defineProps<{ limit: number; total: number }>();
</script>

<template>
  <div
    v-if="total > limit"
    class="row justify-between"
  >
    <ToolButton
      :disabled="!offset"
      @click="offset -= limit"
    >
      {{ $t('previous') }}
    </ToolButton>
    <span class="muted">{{ offset + 1 }}{{ $t('symbol8211') }}{{ Math.min(offset + limit, total) }} {{ $t('of') }}
      {{ total }}</span>
    <ToolButton
      :disabled="offset + limit >= total"
      @click="offset += limit"
    >
      {{ $t('next') }}
    </ToolButton>
  </div>
</template>
