<script setup lang="ts">
import { X } from '@lucide/vue';

import { DialogSurface, ToolButton } from '../controls';
import AssetList from './AssetList.vue';

import type { Images } from '../useImages';

const { images } = defineProps<{ images: Images }>();
const { picker, pick, fromComputer } = images;
</script>

<template>
  <DialogSurface
    v-if="picker"
    modal
    class="image-picker"
    :aria-label="$t('pickImage')"
    @close="picker = undefined"
    @keydown.stop
    @pointerdown.stop
  >
    <header class="row">
      <strong class="grow">{{ $t('pickImage') }}</strong>
      <ToolButton
        variant="icon"
        :tooltip="$t('close')"
        @click="picker = undefined"
      >
        <X />
      </ToolButton>
    </header>
    <div class="body">
      <AssetList
        :images="images"
        @pick="pick"
        @computer="fromComputer"
      />
    </div>
  </DialogSurface>
</template>

<style scoped>
.image-picker {
    width: min(560px, 94vw);
    padding: 0;
}
header {
    display: flex;
    align-items: center;
    padding: 10px 14px;
    border-bottom: 1px solid var(--divider);
}
.image-picker :deep(svg) {
    width: 16px;
    height: 16px;
}
.body {
    display: grid;
    gap: 6px;
    align-content: start;
    height: min(460px, 70vh);
    padding: 8px 14px 14px;
    overflow: auto;
}
.body :deep(.assets) {
    margin-inline: -4px;
    padding-inline: 0;
}
</style>
