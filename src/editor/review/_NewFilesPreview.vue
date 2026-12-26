<script setup lang="ts">
import NewFilesWidth from './_NewFilesWidth.vue';
import PreviewFrame from './PreviewFrame.vue';

import type { CreationPlan } from '../preview/vite';

defineProps<{
    plan: CreationPlan;
    comparison?: { label: string; doc: string }[];
}>();
const width = defineModel<number>('width', { required: true });
const emit = defineEmits<{ ready: [index: number, done: boolean, error: string] }>();
const empty = {};
</script>

<template>
  <div
    v-if="comparison"
    class="comparison"
  >
    <NewFilesWidth v-model="width" />
    <div class="pair">
      <PreviewFrame
        v-for="(side, i) in comparison"
        :key="i + '-' + width"
        :label="side.label"
        :doc="side.doc"
        :width="width"
        :values="empty"
      />
    </div>
  </div>
  <div
    v-if="!comparison"
    class="split"
  >
    <div class="source-pane">
      <div>
        <span class="badge">{{ $t('newFile') }}</span>{{ plan.path }}
      </div>
      <pre>{{ plan.code }}</pre>
    </div>
    <div class="preview-pane">
      <NewFilesWidth v-model="width" />
      <div class="preview-scroll">
        <PreviewFrame
          :key="plan.fingerprint + width"
          :label="$t('componentPreview')"
          :doc="plan.preview.document"
          :width="width"
          :values="empty"
          @ready="(done, error) => emit('ready', 0, done, error)"
        />
      </div>
    </div>
  </div>
</template>
<style scoped>
.comparison {
    flex: 1;
    background: var(--worktop);
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 15px;
    padding: 14px 20px 0;
}
.comparison .tabs {
    align-self: center;
    background: var(--active);
}
.pair {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 20px;
    overflow: auto;
    padding: 2px 2px 10px;
    overflow-wrap: anywhere;
}
@media (max-width: 800px) {
    .pair {
        grid-template-columns: minmax(0, 1fr);
    }
}
.split {
    min-height: 0;
    flex: 1;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.32fr);
    border-block: 1px solid var(--edge);
}
.source-pane,
.preview-pane {
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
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
.badge {
    color: var(--success-ui);
    background: var(--added-bg);
    border-radius: 5px;
    padding: 3px 7px;
    font-size: 11px;
}
.preview-pane {
    background: var(--worktop);
    padding: 14px 18px 0;
    gap: 12px;
}
.preview-pane .tabs {
    align-self: center;
    background: var(--active);
}
.preview-pane .tabs :deep(button) {
    padding-inline: 13px;
}
.preview-scroll {
    position: relative;
    overflow: auto;
    flex: 1;
    padding: 2px 2px 10px;
}
@media (max-width: 800px) {
    .split {
        display: flex;
        flex-direction: column;
        overflow: auto;
    }
    .preview-pane {
        order: -1;
        min-height: 370px;
    }
    .source-pane {
        min-height: 320px;
    }
}
</style>
