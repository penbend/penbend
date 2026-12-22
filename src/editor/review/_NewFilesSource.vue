<script setup lang="ts">
import { ToolButton } from '../controls';

import type { CreationPlan } from '../preview/vite';

defineProps<{ file: CreationPlan['files'][number] }>();
const sourceView = defineModel<boolean>({ required: true });

function lineClass(line: string): string | undefined {
    if (line.startsWith('+') && ! line.startsWith('+++')) {
        return 'addition';
    }

    if (line.startsWith('-') && ! line.startsWith('---')) {
        return 'deletion';
    }
}
</script>

<template>
  <div class="source-pane">
    <div>
      <span
        class="badge"
        :class="{ existing: file.patch }"
      >{{ file.patch ? 'Update' : 'New' }}</span>{{ file.path }}
      <ToolButton
        v-if="file.patch"
        class="ml-auto"
        @click="sourceView = !sourceView"
      >
        {{ sourceView ? 'Show changes' : 'Full source' }}
      </ToolButton>
    </div>
    <pre
      v-if="file.patch && !sourceView"
      class="diff"
    ><span
      v-for="(line, index) in file.patch.split('\n')"
      :key="index"
      :class="lineClass(line)"
    >{{ line }}&#10;</span></pre>
    <pre
      v-if="!file.patch || sourceView"
      :key="file.path"
    >{{ file.code }}</pre>
  </div>
</template>

<style scoped>
.source-pane .badge.existing {
    color: var(--signal);
    background: var(--info-bg);
}
.diff span {
    display: block;
    min-height: 1.55em;
}
.diff .addition {
    background: var(--added-bg);
    color: var(--success-ui);
}
.diff .deletion {
    background: var(--removed-bg);
    color: var(--warning);
}
.source-pane button {
    white-space: nowrap;
}
.source-pane > div {
    padding: 18px 20px;
    display: flex;
    align-items: center;
    gap: 9px;
    color: var(--subtle-ui);
    overflow-wrap: anywhere;
}
pre {
    margin: 0;
    padding: 3px 20px 20px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
    overflow: auto;
    font:
        12px/1.65 ui-monospace,
        monospace;
    color: var(--ink-ui);
}
</style>
