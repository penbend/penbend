<script setup lang="ts">
import { Eye, EyeOff } from '@lucide/vue';
import { ref, useTemplateRef } from 'vue';

import Button from './Button.vue';
import Field from './Field.vue';
import { control, controlSize, type FieldProps } from './fieldStyles';
import { InputControl } from './inputs';

defineOptions({ inheritAttrs: false });
withDefaults(
    defineProps<
        FieldProps & {
            type?: 'email' | 'password' | 'search' | 'tel' | 'text' | 'url';
        }
    >(),
    { type: 'text', size: 'md' },
);

const value = defineModel<string>({ required: true });
const visible = ref(false);
const input = useTemplateRef<HTMLInputElement>('input');
defineExpose({ focus: () => input.value?.focus() });
</script>

<template>
  <Field
    :id="id"
    v-slot="{ id: inputId, describedBy, invalid }"
    :error="error"
    :hint="hint"
    :label="label"
  >
    <div class="relative flex items-center">
      <InputControl
        :id="inputId"
        ref="input"
        v-model="value"
        v-bind="$attrs"
        :aria-describedby="describedBy"
        :aria-invalid="invalid || undefined"
        :class="[
          control,
          controlSize[size],
          type === 'password' && 'pe-control-lg',
        ]"
        :disabled="disabled"
        :type="type === 'password' && visible ? 'text' : type"
        variant="field"
      />
      <div
        v-if="type === 'password'"
        class="absolute end-1 flex"
      >
        <Button
          :aria-label="visible ? $t('hidePassword') : $t('showPassword')"
          :disabled="disabled"
          size="sm"
          variant="ghost"
          icon-only
          @click="visible = !visible"
          @mousedown.prevent
        >
          <component
            :is="visible ? EyeOff : Eye"
            aria-hidden="true"
          />
        </Button>
      </div>
    </div>
  </Field>
</template>
