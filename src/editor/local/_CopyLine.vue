<script setup lang="ts">
import { Check, Copy } from '@lucide/vue';
import { ref, useTemplateRef } from 'vue';

import { ToolButton } from '../controls';

// A text that a person takes to another program.
const props = defineProps<{ text: string; label: string }>();
const copied = ref(false);
const line = useTemplateRef('line');

async function copy(): Promise<void> {
    try {
        await navigator.clipboard.writeText(props.text);
        copied.value = true;
    } catch {
        // Without access to the clipboard, a person can copy the selected text.
        getSelection()?.selectAllChildren(line.value!);
    }
}
</script>
<template>
  <div class="flex items-start gap-1 rounded-control bg-(--surface) p-2">
    <!-- A line ends between two words, never inside an option of a command. -->
    <code
      ref="line"
      class="min-w-0 flex-1 py-1 text-[11px] break-words select-text"
    ><template
      v-for="(word, i) in text.split(' ')"
      :key="i"
    >{{ i ? ' ' : '' }}<span class="inline-block">{{ word }}</span></template></code>
    <ToolButton
      variant="icon"
      :aria-label="copied ? $t('copied') : label"
      :tooltip="copied ? $t('copied') : label"
      @click="copy"
      @blur="copied = false"
    >
      <Check
        v-if="copied"
        class="size-4"
      />
      <Copy
        v-if="!copied"
        class="size-4"
      />
    </ToolButton>
  </div>
</template>
