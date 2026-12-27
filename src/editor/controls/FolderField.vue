<script setup lang="ts">
import { onBeforeUnmount, ref, useTemplateRef, watch } from 'vue';

import Button from './Button.vue';
import Field from './Field.vue';
import { control, controlSize } from './fieldStyles';
import { InputControl } from './inputs';

defineOptions({ inheritAttrs: false });

// A path on the computer of the person. A website cannot open the folder window of the system and
// read the path, so the host does this. An empty answer means that the person closed the window.
const props = defineProps<{
    label: string;
    hint?: string;
    error?: string;
    choose: (signal: AbortSignal) => Promise<string>;
}>();
const value = defineModel<string>({ required: true });
const failure = ref('');
const waiting = ref(false);
const input = useTemplateRef<HTMLInputElement>('input');
const controller = new AbortController();

watch(value, () => {
    failure.value = '';
});

async function browse(): Promise<void> {
    if (waiting.value) {
        return;
    }

    waiting.value = true;
    failure.value = '';

    try {
        const path = await props.choose(controller.signal);

        if (path) {
            value.value = path;
        }
    } catch (error) {
        failure.value = (error as Error).message;
    } finally {
        waiting.value = false;
        input.value?.focus();
    }
}

defineExpose({ browse });

// Also close the window of the system.
onBeforeUnmount(() => controller.abort());
</script>

<template>
  <Field
    v-slot="{ id, describedBy, invalid }"
    :error="error || failure"
    :hint="waiting ? $t('folderWindowOpen') : hint"
    :label="label"
  >
    <div class="flex min-w-0 gap-2">
      <InputControl
        :id="id"
        ref="input"
        v-model="value"
        v-bind="$attrs"
        :aria-describedby="describedBy"
        :aria-invalid="invalid || undefined"
        :class="[control, controlSize.md]"
        autocomplete="off"
        spellcheck="false"
        type="text"
        variant="field"
      />
      <Button
        :loading="waiting"
        variant="secondary"
        @click="browse"
      >
        {{ $t('browseFolders') }}
      </Button>
    </div>
  </Field>
</template>
