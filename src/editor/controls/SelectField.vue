<script setup lang="ts" generic="T extends string | number | null">
import { ChevronDown } from '@lucide/vue';

import Field from './Field.vue';
import { control, controlSize, type FieldProps } from './fieldStyles';
import { SelectControl } from './inputs';

defineOptions({ inheritAttrs: false });
withDefaults(defineProps<FieldProps>(), { size: 'md' });
const value = defineModel<T>({ required: true });
</script>

<template>
  <Field
    :id="id"
    v-slot="{ id: inputId, describedBy, invalid }"
    :error="error"
    :hint="hint"
    :label="label"
  >
    <div class="relative flex min-w-0 items-center">
      <SelectControl
        :id="inputId"
        v-model="value"
        v-bind="$attrs"
        :aria-describedby="describedBy"
        :aria-invalid="invalid || undefined"
        :class="[control, controlSize[size]]"
        :disabled="disabled"
        class="cursor-pointer appearance-none truncate pe-control-lg forced-colors:appearance-auto"
        variant="field"
      >
        <slot />
      </SelectControl>
      <ChevronDown
        aria-hidden="true"
        class="pointer-events-none absolute end-4 size-5 text-muted forced-colors:hidden"
      />
    </div>
  </Field>
</template>
