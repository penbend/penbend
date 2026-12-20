<script setup lang="ts">
import { useId, useTemplateRef } from 'vue';

import { DialogSurface } from './DialogSurface';

defineProps<{ title: string }>();

const titleId = useId();
const dialog = useTemplateRef<HTMLDialogElement>('dialog');
defineExpose({
    showModal: () => dialog.value?.showModal(),
    close: () => dialog.value?.close(),
});
</script>

<template>
  <DialogSurface
    ref="dialog"
    :aria-labelledby="titleId"
    class="m-auto w-full max-w-[400px] rounded-2xl border border-line bg-surface p-7 text-ui text-ink scheme-dark shadow-2xl backdrop:bg-black/55"
  >
    <h2
      :id="titleId"
      class="mb-5 text-[18px] font-semibold tracking-tight wrap-anywhere"
    >
      {{ title }}
    </h2>
    <slot />
  </DialogSurface>
</template>
