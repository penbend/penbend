<script setup lang="ts">
import type { SlotName } from './host';
import type { EditorSession } from './useEditor';

// Show what the host adds at this place. The editor does not know what that is.
defineProps<{ name: SlotName; editor: EditorSession }>();
</script>
<template>
  <component
    :is="editor.managedFile.slots[name]"
    v-if="editor.managedFile?.slots?.[name]"
    :editor="editor"
  />
</template>
