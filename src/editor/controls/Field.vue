<script setup lang="ts">
import { useId } from 'vue';

defineProps<{
    label: string;
    id?: string;
    hint?: string;
    error?: string;
}>();

const generated = useId();
</script>

<template>
  <div
    class="grid min-w-0 gap-2"
    data-ui="field"
  >
    <label
      :for="id ?? generated"
      class="text-ui font-medium text-ink"
      data-ui="label"
    >{{ label }}</label>
    <slot
      :id="id ?? generated"
      :described-by="error || hint ? generated + '-message' : undefined"
      :invalid="!!error"
    />
    <span
      v-if="error || hint"
      :id="generated + '-message'"
      :class="error ? 'text-critical' : 'text-muted'"
      :role="error ? 'alert' : undefined"
      class="text-caption"
      data-ui="message"
    >{{ error || hint }}</span>
  </div>
</template>
