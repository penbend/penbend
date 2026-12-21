<script setup lang="ts">
import { computed } from 'vue';

import { children, frameTag, type Layer, type Page } from '../../core/model';
import { styleFor, variables } from '../../frameworks/vue/export';
import LiveView from '../preview/LiveView.vue';
import { inlineWidths, slotPositions } from '../preview/session';
import LegacyCard from './LegacyCard.vue';

import type { SelectionTarget } from '../../core/layerSelection';

const props = defineProps<{
    page: Page;
    layer: Layer;
    hover: string;
    hoverSite?: SelectionTarget;
    previewOrder?: Record<string, number>;
    textEdit?: { id: string; finish: (value?: string) => void };
}>();
const items = computed(() => children(props.page, props.layer.id).filter((layer) => ! layer.hidden));
const slots = computed(() =>
    items.value
        .filter((layer) => layer.slotName)
        .map((layer) => ({
            id: layer.id,
            name: layer.slotName!,
            before: !! layer.beforeText,
            w: layer.widthMode === 'hug' ? (inlineWidths.get(layer.id) ?? layer.w) : layer.w,
            h: layer.h,
        })),
);
const slotBox = computed(() => {
    const currentLayer = props.layer;

    if (currentLayer.parent && currentLayer.slotName) {
        return slotPositions.get(currentLayer.parent)?.[currentLayer.id];
    }

    return undefined;
});
const projected = computed(() => {
    if (! props.layer.slotName) {
        return;
    }

    const box = slotBox.value;

    return box
        ? { position: 'absolute' as const, left: box.x + 'px', top: box.y + 'px' }
        : { visibility: 'hidden' as const };
});

function textKey(event: KeyboardEvent): void {
    if (event.isComposing) {
        return;
    }

    if (event.key === 'Escape') {
        event.preventDefault();
        props.textEdit?.finish();
    } else if (event.key === 'Enter' && ! event.shiftKey) {
        event.preventDefault();
        const editor = event.currentTarget as HTMLElement;
        editor.blur();
    }
}
</script>
<template>
  <div
    :data-tag="layer.kind === 'frame' ? frameTag(layer) : undefined"
    :style="[
      !layer.parent && variables(page),
      styleFor(page, layer),
      layer.source &&
        layer.widthMode === 'hug' && { width: (inlineWidths.get(layer.id) ?? layer.w) + 'px' },
      layer.source &&
        layer.heightMode === 'hug' && {
          height: layer.h + 'px',
        },
      projected,
      previewOrder && { order: previewOrder[layer.id] },
      !layer.parent && layer.widthMode === 'fill' && { width: layer.w + 'px' },
      !layer.parent && layer.heightMode === 'fill' && { height: layer.h + 'px' },
    ]"
    :data-layer="layer.id"
    :inert="!!layer.locked"
    :class="{ 'hover-layer': hover === layer.id }"
  >
    <template v-if="layer.kind === 'text'">
      <span
        v-if="textEdit?.id === layer.id"
        class="direct-text"
        role="textbox"
        :aria-label="$t('editText')"
        aria-multiline="true"
        contenteditable="plaintext-only"
        @pointerdown.stop
        @dblclick.stop
        @contextmenu.stop
        @keydown.stop="textKey"
        @blur="textEdit?.finish(($event.currentTarget as HTMLElement).innerText)"
      >{{ layer.text }}</span>
      <template v-if="! (textEdit?.id === layer.id)">
        {{ layer.text }}
      </template>
    </template>
    <LiveView
      v-if="! (layer.kind === 'text') && (layer.source)"
      :layer-id="layer.id"
      :standalone="!layer.parent"
      :slot-color="slotBox?.color"
      :hug-width="layer.widthMode === 'hug'"
      :fill-width="layer.widthMode === 'fill'"
      :fill-height="layer.heightMode === 'fill'"
      :slot-layers="slots"
      :hover-child="hoverSite?.layer === layer.id ? hoverSite.child : undefined"
      :definitions="page.definitions"
      :source="layer.source"
      :colors="layer.source.vite ? page.viteTokens?.[layer.source.vite] : undefined"
    />
    <LegacyCard
      v-if="! (layer.kind === 'text') && ! (layer.source) && (layer.kind === 'card')"
      x="0"
      y="0"
      :title="layer.text"
      :country="layer.country"
      :photo="layer.photo"
      :width="String(layer.w)"
      :height="String(layer.h)"
      :radius="layer.radius + 'px'"
      bookmark="yes"
    />
    <template v-if="layer.kind === 'frame' || layer.source">
      <CanvasLayer
        v-for="item in items"
        :key="item.id"
        :page="page"
        :layer="item"
        :hover="hover"
        :preview-order="previewOrder"
        :text-edit="textEdit"
        :hover-site="hoverSite"
      />
    </template>
  </div>
</template>
