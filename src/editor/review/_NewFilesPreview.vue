<script setup lang="ts">
import NewFilesSource from './_NewFilesSource.vue';
import NewFilesWidth from './_NewFilesWidth.vue';
import ImpactFrame from './ImpactFrame.vue';

import type { CreationPlan } from '../preview/vite';

defineProps<{
    active: number;
    files: CreationPlan['files'];
    comparison?: { label: string; doc: string }[];
}>();
const width = defineModel<number>('width', { required: true });
const sourceView = defineModel<boolean>('sourceView', { required: true });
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
      <ImpactFrame
        v-for="(side, i) in comparison"
        :key="i + '-' + width + '-' + active"
        :label="side.label"
        :doc="side.doc"
        :width="width"
        :values="empty"
        standalone
      />
    </div>
  </div>
  <div
    v-if="!comparison"
    class="split"
  >
    <NewFilesSource
      v-model="sourceView"
      :file="files[active]"
    />
    <div class="preview-pane">
      <NewFilesWidth v-model="width" />
      <div class="preview-scroll">
        <div
          v-for="(f, i) in files"
          :key="f.path + width"
          :class="{ parked: active !== i }"
          :inert="active !== i"
        >
          <ImpactFrame
            :label="f.preview.isPage ? 'Page preview' : 'Component preview'"
            :doc="f.preview.document"
            :width="width"
            :values="empty"
            standalone
            @ready="(done, error) => emit('ready', i, done, error)"
          />
        </div>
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
.source-pane :deep(.badge) {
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
.parked {
    position: absolute;
    inset: 2px;
    overflow: hidden;
    pointer-events: none;
    opacity: 0;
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
