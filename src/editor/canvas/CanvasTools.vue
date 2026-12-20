<script setup lang="ts">
import {
    AlignCenter,
    AlignLeft,
    AlignRight,
    Bold,
    ChevronRight,
    Diamond,
    Italic,
    Layers,
    Underline,
} from '@lucide/vue';
import { computed } from 'vue';

import { fonts, type TypeKey } from '../../core/appearance';
import { InputControl, SelectControl, Toolbar, ToolButton } from '../../ui';
import { vOptionPreview } from '../review/optionPreview';

import type { SelectionTarget } from '../../core/layerSelection';
import type { Box } from '../../core/model';

const p = defineProps<{
    path: (SelectionTarget & { name: string; component: boolean })[];
    text?: Partial<Record<TypeKey, string>>;
    bounds?: Box & { frameTop?: number };
}>();
const emit = defineEmits<{
    pick: [id: string, child: string];
    edit: [k: TypeKey, v: string];
    preview: [k: TypeKey, v?: string];
}>();
const family = computed(
    () => p.text?.['font-family']?.split(',')[0].replaceAll('"', '').trim() || 'Inherited',
);
const controls = [
    ['Bold', 'font-weight', '700', '400', Bold],
    ['Italic', 'font-style', 'italic', 'normal', Italic],
    ['Underline', 'text-decoration-line', 'underline', 'none', Underline],
] as const;
const aligns = [
    ['left', AlignLeft],
    ['center', AlignCenter],
    ['right', AlignRight],
] as const;

function active(key: TypeKey, value: string): boolean {
    return key === 'font-weight' ? Number(p.text?.[key]) >= 600 : p.text?.[key] === value;
}

// Near a frame header, keep both the artwork and the frame name visible.
const toolbarTop = computed(() => {
    const currentBounds = p.bounds;

    if (! currentBounds) {
        return 0;
    }

    if (
        currentBounds.frameTop !== undefined &&
        currentBounds.frameTop >= 88 &&
        currentBounds.y >= currentBounds.frameTop &&
        currentBounds.y - currentBounds.frameTop < 104
    ) {
        return currentBounds.frameTop - 78;
    }

    return currentBounds.y > 103 ? currentBounds.y - 54 : currentBounds.y + currentBounds.h + 36;
});

function cancelSize(event: Event): void {
    const input = event.target as HTMLInputElement;
    input.value = String(parseFloat(p.text?.['font-size'] || '16'));
    input.blur();
}

function size(event: Event): void {
    const input = event.target as HTMLInputElement;

    if (input.value) {
        emit(
            'edit',
            'font-size',
            Math.max(1, Math.min(400, Math.round(input.valueAsNumber))) + 'px',
        );
    } else {
        input.value = String(parseFloat(p.text?.['font-size'] || '16'));
    }
}
</script>
<template>
  <nav
    v-if="path.length > 1"
    class="trail float"
    :aria-label="$t('selectionPath')"
    @pointerdown.stop
    @dblclick.stop
    @contextmenu.stop
    @wheel.stop
  >
    <template
      v-for="(item, i) in path"
      :key="item.layer + '/' + item.child"
    >
      <ChevronRight v-if="i" />
      <ToolButton
        :aria-current="i === path.length - 1 ? 'true' : undefined"
        :tooltip="item.name"
        @click="emit('pick', item.layer, item.child)"
      >
        <Diamond v-if="item.component" /><Layers v-if="! (item.component) && (!i)" /><span class="truncate">{{
          item.name
        }}</span>
      </ToolButton>
    </template>
  </nav>
  <Toolbar
    v-if="text && bounds"
    class="quick-type"
    role="toolbar"
    :aria-label="$t('formatTextLayer')"
    :style="{
      left: 'clamp(min(50%, 179px), ' + (bounds.x + bounds.w / 2) + 'px, max(50%, 100% - 179px))',
      top: 'clamp(8px, ' + toolbarTop + 'px, 100% - 114px)',
    }"
    @pointerdown.stop
    @dblclick.stop
    @contextmenu.stop
    @wheel.stop
  >
    <SelectControl
      v-option-preview="(v) => emit('preview', 'font-family', v)"
      :value="family"
      :aria-label="$t('quickFont')"
      @change="emit('edit', 'font-family', ($event.target as HTMLSelectElement).value)"
    >
      <option
        v-if="!fonts.includes(family)"
        disabled
        :value="family"
      >
        {{ family }}
      </option>
      <option
        v-for="f in fonts"
        :key="f"
        :style="{ fontFamily: f }"
      >
        {{ f }}
      </option>
    </SelectControl>
    <InputControl
      :aria-label="$t('quickFontSize')"
      type="number"
      min="1"
      max="400"
      :value="parseFloat(text['font-size'] || '16')"
      @change="size"
      @keydown.enter="($event.target as HTMLInputElement).blur()"
      @keydown.esc.stop="cancelSize"
    />
    <i />
    <ToolButton
      v-for="[name, key, on, off, icon] in controls"
      :key="key"
      variant="icon"
      :tooltip="name"
      :aria-label="'Quick ' + name"
      :aria-pressed="active(key, on)"
      @click="emit('edit', key, active(key, on) ? off : on)"
    >
      <component :is="icon" />
    </ToolButton>
    <i />
    <ToolButton
      v-for="[align, icon] in aligns"
      :key="align"
      variant="icon"
      :aria-label="'Quick align ' + align"
      :tooltip="'Align ' + align"
      :aria-pressed="text['text-align'] === align"
      @click="emit('edit', 'text-align', align)"
    >
      <component :is="icon" />
    </ToolButton>
  </Toolbar>
</template>
<style scoped>
.float {
    display: flex;
    align-items: center;
    z-index: 5;
    white-space: nowrap;
    max-width: calc(100% - 16px);
}
.trail {
    bottom: 59px;
    gap: 2px;
    max-width: min(76%, 580px);
}
.trail button {
    display: flex;
    align-items: center;
    gap: 5px;
    max-width: 144px;
    min-width: 0;
    padding: 0 6px;
    color: var(--subtle-ui);
}
.trail button[aria-current] {
    color: var(--ink-ui);
    font-weight: 550;
}
.trail svg {
    flex: none;
    color: var(--subtle-ui);
}
.trail > svg {
    width: 12px;
}
.quick-type {
    bottom: auto;
    gap: 2px;
}
.quick-type .control {
    color: var(--ink-ui);
    font-size: 12px;
    padding-left: 6px;
    min-width: 0;
    background-color: var(--surface);
}
.quick-type select {
    width: 96px;
    text-overflow: ellipsis;
}
.quick-type input {
    width: 41px;
    padding-right: 2px;
    text-align: center;
}
.quick-type button {
    min-width: 24px;
    width: 26px;
    padding: 0;
}
.quick-type i {
    margin: 0 2px;
}
</style>
